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

// packedChunk is one history chunk of a finished battle, stored as the
// compressed JSON array the clients get. It travels alone in its batch.
type packedChunk struct {
	event.EventBase
	data []byte
	// enables are the conditions switched on in the chunk, less those the
	// segment's earlier chunks already list.
	enables []condKey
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
	pc := &packedChunk{EventBase: event.EventBase{EventId: event.EventIdPackedHistory}, data: bytes.Clone(z.Bytes())}
	for _, e := range evs {
		if ce, ok := e.(*event.EventCharacterConditionEnable); ok {
			if k := (condKey{ce.Id, ce.CCId}); !seen[k] {
				seen[k] = true
				pc.enables = append(pc.enables, k)
			}
		}
	}
	return pc, nil
}

// text returns the JSON array of the chunk's events.
func (p *packedChunk) text() ([]byte, error) {
	return io.ReadAll(flate.NewReader(bytes.NewReader(p.data)))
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

// packHistoryLocked starts compressing finished segments unless that already
// runs. The caller holds the publisher lock.
func (t *eventPublisher) packHistoryLocked() {
	if t.histPacking {
		return
	}
	if _, _, ok := t.hist.unpacked(); !ok {
		return
	}
	t.histPacking = true
	go t.packHistory()
}

// packHistory compresses outside the lock: events of a finished segment
// never change, and setPacked ignores a segment evicted meanwhile.
func (t *eventPublisher) packHistory() {
	for {
		t.Lock()
		seq, chunks, ok := t.hist.unpacked()
		if !ok {
			t.histPacking = false
			t.Unlock()
			return
		}
		t.Unlock()

		seen := map[condKey]bool{}
		packed := make([]*packedChunk, 0, len(chunks))
		for _, c := range chunks {
			pc, err := packChunk(c, seen)
			if err != nil {
				logger.Println("history: segment stays uncompressed:", err)
				packed = nil
				break
			}
			packed = append(packed, pc)
		}
		t.Lock()
		t.hist.setPacked(seq, packed)
		t.Unlock()
	}
}
