package app

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

func opPacket(op packet.OpCode, id uint64, elems ...packet.IMessageElem) *packet.GamePacket {
	return &packet.GamePacket{At: time.Unix(100, 0), Op: op, Id: id, Msg: elems}
}

func deckPacket(id uint64, cards ...uint16) *packet.GamePacket {
	p := opPacket(packet.OpcodeCardDeck, id, packet.NewMessageElemByte(1))
	for _, c := range cards {
		p.Msg = append(p.Msg, packet.NewMessageElemShort(c))
	}
	return p
}

func levelsPacket(id uint64, level uint16) *packet.GamePacket {
	p := opPacket(packet.OpcodeCardLevels, id, packet.NewMessageElemShort(22))
	for c := uint16(1); c <= 22; c++ {
		p.Msg = append(p.Msg, packet.NewMessageElemShort(c), packet.NewMessageElemShort(level))
	}
	return p
}

func lastAstrology(t *testing.T, p *eventPublisher) string {
	t.Helper()
	out := "none"
	for _, e := range p.pendingEvents {
		if a, ok := e.(*event.EventOwnerAstrology); ok {
			b, err := json.Marshal(struct{ C, A, D, L any }{a.Charts, a.Active, a.Deck, len(a.CardLevels)})
			if err != nil {
				t.Fatal(err)
			}
			out = string(b)
		}
	}
	return out
}

func TestOwnerAstrology(t *testing.T) {
	p := newTestPublisher()
	own := ownCharacterIdBase + 5
	check := func(when, want string) {
		t.Helper()
		if got := lastAstrology(t, p); got != want {
			t.Errorf("%s: %s, want %s", when, got, want)
		}
	}
	p.setOwnerCharacter(own, "A")
	check("nothing read", "none")

	p.setOwnerCharts([][][]uint16{nil, {{1}}, nil, nil}, 100)
	p.handlePacket(deckPacket(own, 21, 13, 0, 0, 0))
	p.handlePacket(levelsPacket(own, 7))
	p.handlePacket(opPacket(packet.OpcodeActiveChart, own, packet.NewMessageElemShort(1)))
	full := `{"C":[null,[[1]],null,null],"A":1,"D":[21,13,0,0,0],"L":22}`
	check("all read", full)

	n := len(p.pendingEvents)
	p.handlePacket(deckPacket(own, 21, 13, 0, 0, 0))
	p.handlePacket(deckPacket(own+1, 1, 1, 1, 1, 1))
	for _, e := range p.pendingEvents[n:] {
		if _, ok := e.(*event.EventOwnerAstrology); ok {
			t.Error("the same deck, or another character's, was published")
		}
	}

	p.Lock()
	lead := p.leadEventsLocked(false)
	p.Unlock()
	found := false
	for _, e := range lead {
		_, ok := e.(*event.EventOwnerAstrology)
		found = found || ok
	}
	if !found {
		t.Error("a new client does not get it")
	}

	// A bad one is not read, and does not leave the old value.
	p.handlePacket(deckPacket(own, 21))
	check("unreadable deck", `{"C":[null,[[1]],null,null],"A":1,"D":null,"L":22}`)

	p.setOwnerCharacter(own+1, "B")
	p.Lock()
	left := p.ownerAstrologyLocked(0)
	p.Unlock()
	if left != nil {
		t.Errorf("the next character has %+v", left)
	}
	p.handlePacket(deckPacket(own+1, 0, 0, 0, 0, 0))
	check("the next character", `{"C":null,"A":null,"D":[0,0,0,0,0],"L":0}`)
}

func TestOwnerReadsAstrology(t *testing.T) {
	p := newTestPublisher()
	own := ownCharacterIdBase + 5
	p.setOwnerCharacter(own, "A")
	p.snapshot = snapshotRead{at: 50}
	reads := func() string {
		p.Lock()
		defer p.Unlock()
		r := p.ownerReadsLocked(0)
		b, _ := json.Marshal([]*event.ReadState{r.Charts, r.Cards})
		return string(b)
	}
	if got := reads(); got != `[{"at":50,"failed":true},null]` {
		t.Errorf("unreadable charts: %s", got)
	}
	p.setOwnerCharts([][][]uint16{nil, nil, nil, nil}, 50)
	p.handlePacket(deckPacket(own, 0, 0, 0, 0, 0))
	if got := reads(); got != `[{"at":50},{"at":100}]` {
		t.Errorf("read, with nothing in it: %s", got)
	}
	p.handlePacket(opPacket(packet.OpcodeActiveChart, own, packet.NewMessageElemShort(9)))
	if got := reads(); got != `[{"at":50},{"at":100,"failed":true}]` {
		t.Errorf("unreadable chart in use: %s", got)
	}
}
