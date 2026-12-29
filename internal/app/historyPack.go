package app

import (
	"bytes"
	"compress/flate"
	"encoding/json"
	"io"

	"github.com/mickey9910326/mogugi/lib/event"
	"golang.org/x/net/websocket"
)

// packMinEvents: smaller finished segments are not worth compressing.
const packMinEvents = 500

// condKey names one condition of one entity.
type condKey struct {
	id string
	cc uint32
}

// packedChunk is one full history chunk, stored as the
// compressed JSON array the clients get. It travels alone in its batch.
type packedChunk struct {
	event.EventBase
	data []byte
	// enables are the conditions switched on in the chunk, less those the
	// segment's earlier chunks already list.
	enables []condKey
	// ids are the event types in the chunk; drop lists those a client does not want.
	ids  map[event.EventId]bool
	drop map[event.EventId]bool
}

func packChunk(evs []event.IEvent, seen map[condKey]bool) (*packedChunk, error) {
	text, err := json.Marshal(evs)
	if err != nil {
		return nil, err
	}
	var z bytes.Buffer
	w, err := flate.NewWriter(&z, flate.DefaultCompression)
	if err != nil {
		return nil, err
	}
	if _, err := w.Write(text); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	pc := &packedChunk{EventBase: event.EventBase{EventId: event.EventIdPackedHistory}, data: bytes.Clone(z.Bytes()), ids: map[event.EventId]bool{}}
	for _, e := range evs {
		pc.ids[e.GetEventId()] = true
		if ce, ok := e.(*event.EventCharacterConditionEnable); ok {
			if k := (condKey{ce.Id, ce.CCId}); !seen[k] {
				seen[k] = true
				pc.enables = append(pc.enables, k)
			}
		}
	}
	return pc, nil
}

// filtered returns the chunk as a client with filter f gets it, nil when
// nothing is left. f must decide by event type alone. The events are only
// read when the chunk is sent, so the publisher lock is not held for it.
func (p *packedChunk) filtered(f func(event.IEvent) bool) *packedChunk {
	drop := map[event.EventId]bool{}
	for id := range p.ids {
		if !f(&event.EventBase{EventId: id}) {
			drop[id] = true
		}
	}
	switch len(drop) {
	case 0:
		return p
	case len(p.ids):
		return nil
	}
	c := *p
	c.drop = drop
	return &c
}

// text returns the JSON array of the chunk's events.
func (p *packedChunk) text() ([]byte, error) {
	all, err := io.ReadAll(flate.NewReader(bytes.NewReader(p.data)))
	if err != nil || len(p.drop) == 0 {
		return all, err
	}
	var evs []json.RawMessage
	if err := json.Unmarshal(all, &evs); err != nil {
		return nil, err
	}
	kept := evs[:0]
	for _, e := range evs {
		var head struct{ EventId event.EventId }
		if err := json.Unmarshal(e, &head); err != nil {
			return nil, err
		}
		if !p.drop[head.EventId] {
			kept = append(kept, e)
		}
	}
	return json.Marshal(kept)
}

// sendBatch writes one batch as a JSON array; a packed chunk becomes the
// same text its events would have been.
func sendBatch(ws *websocket.Conn, events []event.IEvent) error {
	if len(events) == 1 {
		if pc, ok := events[0].(*packedChunk); ok {
			text, err := pc.text()
			if err != nil {
				return err
			}
			return websocket.Message.Send(ws, string(text))
		}
	}
	return websocket.JSON.Send(ws, events)
}

// packHistoryLocked starts compressing full chunks unless that already
// runs. The caller holds the publisher lock.
func (t *eventPublisher) packHistoryLocked() {
	if t.histPacking {
		return
	}
	if _, ok := t.hist.unpacked(); !ok {
		return
	}
	t.histPacking = true
	go t.packHistory()
}

// packHistory compresses outside the lock: the events of a job never
// change, and setPacked ignores a segment evicted meanwhile.
func (t *eventPublisher) packHistory() {
	for {
		t.Lock()
		job, ok := t.hist.unpacked()
		if !ok {
			t.histPacking = false
			t.Unlock()
			return
		}
		t.Unlock()

		packed := make([]*packedChunk, 0, len(job.chunks))
		for _, c := range job.chunks {
			pc, err := packChunk(c, job.seen)
			if err != nil {
				logger.Println("history: segment stays uncompressed:", err)
				packed = nil
				break
			}
			packed = append(packed, pc)
		}
		t.Lock()
		t.hist.setPacked(job, packed)
		t.Unlock()
	}
}
