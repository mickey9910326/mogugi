package app

import (
	"reflect"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// ownerAstrology is the star charts and cards of the current character. The
// game sends them again with every snapshot; a nil field was not read.
type ownerAstrology struct {
	charts  [][][]uint16
	active  *uint8
	deck    []uint16
	levels  []uint16
	cardsAt int64                      // of the last card packet, 0 = none yet
	failed  map[packet.OpCode]bool     // card packets that could not be read
	last    *event.EventOwnerAstrology // last one published, for dedupe
}

// ownerAstrologyLocked is nil while nothing was read. Caller holds t.Lock.
func (t *eventPublisher) ownerAstrologyLocked(at int64) *event.EventOwnerAstrology {
	a := t.astrology
	if a.charts == nil && a.active == nil && a.deck == nil && a.levels == nil {
		return nil
	}
	return &event.EventOwnerAstrology{
		EventBase: event.EventBase{EventId: event.EventIdOwnerAstrology, At: at, Id: strconv.FormatUint(t.ownerId, 10)},
		Charts:    a.charts, Active: a.active, Deck: a.deck, CardLevels: a.levels,
	}
}

// publishAstrology sends the charts and cards unless they are the same as last time.
func (t *eventPublisher) publishAstrology(at int64) {
	t.Lock()
	e, last := t.ownerAstrologyLocked(at), t.astrology.last
	if e == nil && last != nil { // what there was cannot be read any more
		e = &event.EventOwnerAstrology{EventBase: last.EventBase}
	}
	if e == nil {
		t.Unlock()
		return
	}
	if last != nil {
		e.At = last.At
		if reflect.DeepEqual(last, e) {
			t.Unlock()
			return
		}
		e.At = at
	}
	t.astrology.last = e
	t.Unlock()
	t.publish(e)
}

// setOwnerCharts takes the charts of the owner's snapshot, nil = unreadable.
func (t *eventPublisher) setOwnerCharts(charts [][][]uint16, at int64) {
	t.Lock()
	t.astrology.charts = charts
	t.Unlock()
	t.publishAstrology(at)
}

// handleCards applies the card packets that follow the owner's snapshot.
func (t *eventPublisher) handleCards(p *packet.GamePacket) {
	at := p.At.Unix()
	t.Lock()
	if p.Id == 0 || p.Id != t.ownerId {
		t.Unlock()
		return
	}
	a := &t.astrology
	ok := false
	switch p.Op {
	case packet.OpcodeActiveChart:
		var n uint8
		a.active = nil
		if n, ok = packet.ParseActiveChart(p.Msg); ok {
			a.active = &n
		}
	case packet.OpcodeCardDeck:
		a.deck, ok = packet.ParseCardDeck(p.Msg)
	case packet.OpcodeCardLevels:
		a.levels, ok = packet.ParseCardLevels(p.Msg)
	}
	a.cardsAt = at
	if ok {
		delete(a.failed, p.Op)
	} else {
		if a.failed == nil {
			a.failed = map[packet.OpCode]bool{}
		}
		a.failed[p.Op] = true
		itemLogger.Printf("star chart cards: unexpected %v of %d elements", p.Op, len(p.Msg))
	}
	t.Unlock()
	t.publishAstrology(at)
	t.publishOwnerReads(at)
}
