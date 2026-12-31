package app

import (
	"encoding/binary"
	"math"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const (
	skillPlayInstrument uint16 = 10003
	skillCollapseWave   uint16 = 59005

	waveCastKind   = 778 // 0x9093: sub 1 starts the cast, sub 2 completes it
	resonanceKind  = 457 // 0x9093 on a rock: (kind, long, byte flag, "stance", name, ...)
	orbKind        = 905 // 0x9093: sub 1 is (kind, 1, float, int, n, n * (x, y, id))
	rockPropClass  = 49205
	arenaX, arenaY = 25156.0, 36745.0
	// The mechanic's rocks sit this far from the centre at 12/3/6/9; a single
	// fragment of the same class lands anywhere else.
	rockDistance, rockSlack = 4400.0, 150.0
)

func isOrbRace(race uint32) bool { return race >= 7616 && race <= 7618 }

// rockClock is 12, 3, 6 or 9 for a rock on the mechanic's spot there, else 0.
func rockClock(x, y float64) int {
	for i, off := range [][2]float64{{0, 1}, {1, 0}, {0, -1}, {-1, 0}} {
		if math.Hypot(x-arenaX-off[0]*rockDistance, y-arenaY-off[1]*rockDistance) <= rockSlack {
			return []int{12, 3, 6, 9}[i]
		}
	}
	return 0
}

type rockMark struct {
	clock int
	done  bool // all resonated; later warnings must not undo it
}

// intElem reads a discriminator whatever its integer width.
func intElem(m packet.Message, i int) (uint32, bool) {
	if i >= len(m) {
		return 0, false
	}
	switch v := m[i].Data().(type) {
	case uint8:
		return uint32(v), true
	case uint16:
		return uint32(v), true
	case uint32:
		return v, true
	}
	return 0, false
}

// clockOf is the clock hour of a position around the arena centre, +y being 12.
func clockOf(x, y float64) int {
	h := (int(math.Round(math.Atan2(x-arenaX, y-arenaY)*6/math.Pi)) + 12) % 12
	if h == 0 {
		return 12
	}
	return h
}

func (t *eventPublisher) publishCast(p *packet.GamePacket, id uint64, skill uint16, stop bool) {
	t.publish(&event.EventCastStart{
		EventBase: event.EventBase{EventId: event.EventIdCastStart, At: p.At.Unix(), Id: strconv.FormatUint(id, 10)},
		SkillId:   skill,
		Ms:        p.At.UnixMilli(),
		Stop:      stop,
	})
}

func (t *eventPublisher) publishMark(p *packet.GamePacket, id uint64, kind string, clock int, state string) {
	t.publish(&event.EventFieldMark{
		EventBase: event.EventBase{EventId: event.EventIdFieldMark, At: p.At.Unix(), Id: strconv.FormatUint(id, 10)},
		Kind:      kind,
		Clock:     clock,
		State:     state,
	})
}

// 0x6988 is owner-only, so like 0x6984 it is keyed by ownerId.
func (t *eventPublisher) handleInstrumentStart(p *packet.GamePacket) {
	if len(p.Msg) < 1 || p.Msg[0].Type() != packet.MessageElemTypeShort ||
		p.Msg[0].Data().(uint16) != skillPlayInstrument {
		return
	}
	t.Lock()
	ownerId := t.ownerId
	t.Unlock()
	t.publishCast(p, ownerId, skillPlayInstrument, false)
}

func (t *eventPublisher) handleWaveCast(p *packet.GamePacket) {
	if kind, ok := intElem(p.Msg, 0); !ok || kind != waveCastKind {
		return
	}
	if sub, ok := intElem(p.Msg, 1); ok && (sub == 1 || sub == 2) {
		t.publishCast(p, p.Id, skillCollapseWave, sub == 2)
	}
}

// rockPosition reads the class and position out of the prop's binary element.
func rockPosition(m packet.Message) (class uint32, x, y float64, ok bool) {
	for _, e := range m {
		b, isBin := e.Data().([]byte)
		if !isBin || len(b) < 20 {
			continue
		}
		f := func(off int) float64 {
			return float64(math.Float32frombits(binary.LittleEndian.Uint32(b[off:])))
		}
		return binary.LittleEndian.Uint32(b), f(8), f(16), true
	}
	return 0, 0, 0, false
}

func (t *eventPublisher) handlePropAppear(p *packet.GamePacket) {
	if len(p.Msg) < 2 || p.Msg[0].Type() != packet.MessageElemTypeLong {
		return
	}
	id := p.Msg[0].Data().(uint64)
	class, x, y, ok := rockPosition(p.Msg)
	clock := 0
	if ok && class == rockPropClass {
		clock = rockClock(x, y)
	}

	t.Lock()
	if clock == 0 {
		delete(t.rocks, id) // prop ids are reused
		t.Unlock()
		return
	}
	if r := t.rocks[id]; r != nil && r.clock == clock {
		t.Unlock()
		return
	}
	if t.rocks == nil {
		t.rocks = make(map[uint64]*rockMark)
	}
	t.rocks[id] = &rockMark{clock: clock}
	t.Unlock()
	t.publishMark(p, id, "rock", clock, "on")
}

func (t *eventPublisher) handlePropDisappear(p *packet.GamePacket) {
	if len(p.Msg) < 1 || p.Msg[0].Type() != packet.MessageElemTypeLong {
		return
	}
	id := p.Msg[0].Data().(uint64)
	t.Lock()
	r := t.rocks[id]
	delete(t.rocks, id)
	t.Unlock()
	if r != nil {
		t.publishMark(p, id, "rock", r.clock, "gone")
	}
}

// Flag 0 shows a warning and 1 removes it: E4 is one rock resonating, E5 is
// all of them done (sent right after E4 is removed).
func (t *eventPublisher) handleRockResonance(p *packet.GamePacket) {
	if kind, ok := intElem(p.Msg, 0); !ok || kind != resonanceKind || len(p.Msg) < 5 {
		return
	}
	flag, ok := intElem(p.Msg, 2)
	name, isName := msgString(p, 4)
	if !ok || !isName || flag > 1 {
		return
	}

	t.Lock()
	r := t.rocks[p.Id]
	state := ""
	if r != nil && !r.done {
		switch {
		case name == "BT_VE_E4_Warning" && flag == 0:
			state = "lit"
		case name == "BT_VE_E4_Warning":
			state = "on"
		case name == "BT_VE_E5_Warning" && flag == 0:
			state, r.done = "done", true
		}
	}
	clock := 0
	if r != nil {
		clock = r.clock
	}
	t.Unlock()
	if state != "" {
		t.publishMark(p, p.Id, "rock", clock, state)
	}
}

// markOrbLocked makes the entity's life publish like a boss's. Caller holds
// the lock.
func (t *eventPublisher) markOrbLocked(id uint64) {
	if t.orbEntities == nil {
		t.orbEntities = make(map[uint64]bool)
	}
	t.orbEntities[id] = true
}

func (t *eventPublisher) handleOrbs(p *packet.GamePacket) {
	if kind, ok := intElem(p.Msg, 0); !ok || kind != orbKind {
		return
	}
	sub, ok := intElem(p.Msg, 1)
	n, okN := intElem(p.Msg, 4)
	if !ok || !okN || sub != 1 || n > 16 || len(p.Msg) < 5+3*int(n) {
		return
	}
	for m := p.Msg[5:]; n > 0; n, m = n-1, m[3:] {
		x, okX := m[0].Data().(float32)
		y, okY := m[1].Data().(float32)
		id, okId := m[2].Data().(uint64)
		if !okX || !okY || !okId {
			return
		}
		// Covers a capture that started after the orb appeared.
		t.Lock()
		t.markOrbLocked(id)
		t.Unlock()
		t.publishMark(p, id, "orb", clockOf(float64(x), float64(y)), "on")
	}
}
