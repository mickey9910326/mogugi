package app

import "github.com/mickey9910326/mogugi/lib/event"

const (
	historyChunkEvents = 2000
	historyGapSeconds  = 60
)

// eventCost estimates the bytes one event holds in the backend history plus
// one UI window. Measured on a 2.4M-event replay (backend 96/481/~150 B,
// frontend ~618/~278/~86 B for damage/condition/other).
func eventCost(e event.IEvent) int64 {
	switch e.GetEventId() {
	case event.EventIdDamage:
		return 700
	case event.EventIdCharacterConditionEnable:
		return 750
	default:
		return 250
	}
}

// histSegment is one battle's events, chunked to avoid copying big slices.
type histSegment struct {
	start        int64
	pinned       bool
	lastDamageAt int64
	cost         int64
	events       [][]event.IEvent
	n            int

	// packed holds the compressed chunks; events holds what follows them.
	seq       uint64
	packed    []*packedChunk
	packSeen  map[condKey]bool // enables listed in packed; only packHistory uses it
	noPack    bool             // compressing failed; keep the events
	lastOwner event.IEvent     // last owner change, kept readable
}

// eventHistory keeps the current source's events in battle segments so the
// oldest can be dropped whole under a byte budget. Not safe for concurrent
// use; the publisher's mutex guards it.
type eventHistory struct {
	segs   []histSegment
	total  int64
	budget int64
	cut    bool
	// lostOwner is the last owner change evicted with an old segment; replays
	// lead with it so older fights keep the character that played them.
	lostOwner event.IEvent
	nextSeq   uint64
}

// historyKeeps reports whether an event belongs in the history. System events
// and the ones the lead snapshot replays are left out.
func historyKeeps(e event.IEvent) bool {
	switch id := e.GetEventId(); id {
	case event.EventIdStatUpdate, event.EventIdCaptureStatus,
		event.EventIdOwnerEquipment, event.EventIdOwnerStats, event.EventIdOwnerProfile,
		event.EventIdTuairim:
		return false
	default:
		return id > 0
	}
}

func atOf(e event.IEvent) int64 {
	if a, ok := e.(interface{ GetAt() int64 }); ok {
		return a.GetAt()
	}
	return 0
}

// setBudget sets the byte budget; 0 means unlimited.
func (h *eventHistory) setBudget(bytes int64) { h.budget = bytes }

// startSegment opens a segment for the next event; an empty current one is
// reused.
func (h *eventHistory) startSegment(at int64, pinned bool) {
	if n := len(h.segs); n > 0 && h.segs[n-1].n == 0 {
		h.segs[n-1].start = at
		h.segs[n-1].pinned = pinned
		return
	}
	h.addSegment(histSegment{start: at, pinned: pinned})
}

// append stores the batch, returns the starts of gap-opened segments and, if
// the budget forced eviction, the new oldest segment's start (else 0).
func (h *eventHistory) append(batch []event.IEvent) (boundaries []int64, evictedBefore int64) {
	for _, e := range batch {
		if !historyKeeps(e) {
			continue
		}
		if len(h.segs) == 0 {
			h.addSegment(histSegment{start: atOf(e)})
		}
		isDmg := e.GetEventId() == event.EventIdDamage
		var at int64
		if isDmg {
			at = atOf(e)
			cur := &h.segs[len(h.segs)-1]
			if !cur.pinned && cur.lastDamageAt != 0 && at-cur.lastDamageAt > historyGapSeconds {
				h.addSegment(histSegment{start: at})
				boundaries = append(boundaries, at)
			}
		}
		cur := &h.segs[len(h.segs)-1]
		if isDmg {
			cur.lastDamageAt = at
		}
		if e.GetEventId() == event.EventIdOwnerCharacter {
			cur.lastOwner = e
		}
		if k := len(cur.events); k == 0 || len(cur.events[k-1]) >= historyChunkEvents {
			cur.events = append(cur.events, nil)
		}
		k := len(cur.events) - 1
		cur.events[k] = append(cur.events[k], e)
		cur.n++
		c := eventCost(e)
		cur.cost += c
		h.total += c
	}
	for h.budget > 0 && h.total > h.budget && len(h.segs) > 1 {
		old := &h.segs[0]
		if old.lastOwner != nil {
			h.lostOwner = old.lastOwner
		}
		h.total -= old.cost
		h.segs[0] = histSegment{}
		h.segs = h.segs[1:]
		h.cut = true
		evictedBefore = h.segs[0].start
	}
	return boundaries, evictedBefore
}

func (h *eventHistory) addSegment(s histSegment) {
	h.nextSeq++
	s.seq = h.nextSeq
	h.segs = append(h.segs, s)
}

// packJob is a run of chunks that no longer change, first in their segment.
type packJob struct {
	seq    uint64
	chunks [][]event.IEvent
	seen   map[condKey]bool
}

// unpacked returns the oldest chunks still worth compressing: all of a
// finished segment, or the full chunks of the running one.
func (h *eventHistory) unpacked() (packJob, bool) {
	for i := range h.segs {
		s := &h.segs[i]
		k := len(s.events)
		if i == len(h.segs)-1 {
			k-- // still being filled
		}
		if k <= 0 || s.noPack || s.n < packMinEvents {
			continue
		}
		if s.packSeen == nil {
			s.packSeen = map[condKey]bool{}
		}
		return packJob{s.seq, s.events[:k:k], s.packSeen}, true
	}
	return packJob{}, false
}

// setPacked swaps the job's chunks for their compressed form; nil marks the
// segment as not compressible. A segment that is gone is ignored.
func (h *eventHistory) setPacked(j packJob, packed []*packedChunk) {
	for i := range h.segs {
		if s := &h.segs[i]; s.seq == j.seq {
			if packed == nil {
				s.noPack = true
				return
			}
			s.packed = append(s.packed, packed...)
			// A copy, so the old array does not keep the swapped events alive.
			s.events = append([][]event.IEvent(nil), s.events[len(j.chunks):]...)
			return
		}
	}
}

// reset keeps nextSeq, so a segment being compressed is never mistaken for a new one.
func (h *eventHistory) reset() { *h = eventHistory{budget: h.budget, nextSeq: h.nextSeq} }

// chunks returns a shallow copy, led by the last evicted owner change if
// any; the events inside are read-only. A compressed chunk is a batch of its
// own holding one packedChunk.
func (h *eventHistory) chunks() [][]event.IEvent {
	var out [][]event.IEvent
	if h.lostOwner != nil {
		out = append(out, []event.IEvent{h.lostOwner})
	}
	for i := range h.segs {
		out = h.segs[i].appendChunks(out)
	}
	return out
}

func (s *histSegment) appendChunks(out [][]event.IEvent) [][]event.IEvent {
	for _, pc := range s.packed {
		out = append(out, []event.IEvent{pc})
	}
	return append(out, s.events...)
}

// currentChunks is lostOwner plus the last segment only.
func (h *eventHistory) currentChunks() [][]event.IEvent {
	var out [][]event.IEvent
	if h.lostOwner != nil {
		out = append(out, []event.IEvent{h.lostOwner})
	}
	if n := len(h.segs); n > 0 {
		out = h.segs[n-1].appendChunks(out)
	}
	return out
}

func (h *eventHistory) bytes() int64 { return h.total }

// truncated reports whether old events were ever dropped.
func (h *eventHistory) truncated() bool { return h.cut }
