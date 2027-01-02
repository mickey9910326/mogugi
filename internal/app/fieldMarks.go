package app

import (
	"encoding/binary"
	"math"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
	"github.com/mickey9910326/mogugi/lib/util"
)

const (
	skillPlayInstrument uint16 = 10003 // the SkillId of a performance with a score
	skillCollapseWave   uint16 = 59005
	skillRally          uint16 = 58014 // 力量團聚: 覺醒 for the party, but not for its caster

	waveCastKind   = 778 // 0x9093: sub 1 starts the cast, sub 2 completes it
	resonanceKind  = 457 // 0x9093 on a rock: (kind, long, byte flag, "stance", name, ...)
	orbKind        = 905 // 0x9093: sub 1 is (kind, 1, float, int, n, n * (x, y, id))
	ballKind       = 898 // 0x9093: sub 0 (.., cap ms at 7), sub 1 (kind, 1, absorbed, elapsed ms, left), sub 100 ends it
	ballEmpty      = 0.2 // the ball bursts once `left` falls from 1 to this
	rumbleCategory = 279 // 0x6D62 of 二王; motion 13 also ends each wave, so the reader checks its life
	rumbleMotion   = 13
	roomMarkKind   = 226 // 0x9093 on a player: sub 0 puts an effect on, sub 1 takes it off
	roomMarkName   = "VT_ER_E2_01" // 四王's 安全屋 comes to this player 1.6 s later
	rockPropClass  = 49205
	performClass   = 45528 // the prop standing for a performance: Msg 10 has a score, 23 start (server time), 27 performer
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

// publishCast reports a cast begun ageMs before the packet.
func (t *eventPublisher) publishCast(p *packet.GamePacket, id uint64, skill uint16, stop bool, ageMs int64) {
	t.publish(&event.EventCastStart{
		EventBase: event.EventBase{EventId: event.EventIdCastStart, At: p.At.Unix(), Id: strconv.FormatUint(id, 10)},
		SkillId:   skill,
		Ms:        p.At.UnixMilli() - ageMs,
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

// performance reads a performance prop played from a score; an improvised one has none.
func performance(m packet.Message) (performer, start uint64, ok bool) {
	if class, isInt := intElem(m, 1); !isInt || class != performClass || len(m) < 28 {
		return 0, 0, false
	}
	scored, _ := intElem(m, 10)
	start, isStart := m[23].Data().(uint64)
	performer, isId := m[27].Data().(uint64)
	return performer, start, scored == 1 && isStart && isId && performer != 0
}

// performanceAge is how long ago a performance began: one coming into view is
// already under way. Small ages are clock noise. The caller holds the lock.
func (t *eventPublisher) performanceAge(p *packet.GamePacket, start uint64) int64 {
	offset, ok := t.clock.offsetMs()
	if !ok || start == 0 {
		return 0
	}
	age := p.At.UnixMilli() + offset - util.MabiTimeUnixMilli(start)
	if age < 1000 {
		return 0
	}
	return age
}

func (t *eventPublisher) handleWaveCast(p *packet.GamePacket) {
	if kind, ok := intElem(p.Msg, 0); !ok || kind != waveCastKind {
		return
	}
	if sub, ok := intElem(p.Msg, 1); ok && (sub == 1 || sub == 2) {
		t.publishCast(p, p.Id, skillCollapseWave, sub == 2, 0)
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

	performer, start, performed := performance(p.Msg)

	t.Lock()
	delete(t.performers, id) // prop ids are reused
	if performed {
		if t.performers == nil {
			t.performers = make(map[uint64]uint64)
		}
		t.performers[id] = performer
		age := t.performanceAge(p, start)
		t.Unlock()
		t.publishCast(p, performer, skillPlayInstrument, false, age)
		return
	}
	if clock == 0 {
		delete(t.rocks, id)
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
	performer, performed := t.performers[id]
	delete(t.performers, id)
	t.Unlock()
	if performed {
		t.publishCast(p, performer, skillPlayInstrument, true, 0)
	}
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

type ballState struct {
	endMs       int64
	left, total int // hits it still takes, of those it takes in all
}

func (t *eventPublisher) publishBall(p *packet.GamePacket, b ballState, gone bool) {
	t.publish(&event.EventLightningBall{
		EventBase: event.EventBase{EventId: event.EventIdLightningBall, At: p.At.Unix(), Id: strconv.FormatUint(p.Id, 10)},
		EndMs:     b.endMs,
		Left:      b.left,
		Total:     b.total,
		Gone:      gone,
	})
}

// A ball whose start was missed stays untold: the ticks do not carry its cap.
func (t *eventPublisher) handleLightningBall(p *packet.GamePacket) {
	if kind, ok := intElem(p.Msg, 0); !ok || kind != ballKind {
		return
	}
	sub, ok := intElem(p.Msg, 1)
	if !ok {
		return
	}
	if sub == 0 {
		capMs, ok := intElem(p.Msg, 7)
		if !ok {
			return
		}
		// The 20 s ball loses 0.08 a hit, the 15 s one 0.1.
		total := 10
		if capMs <= 15_000 {
			total = 8
		}
		b := ballState{endMs: p.At.UnixMilli() + int64(capMs), left: total, total: total}
		t.Lock()
		if t.balls == nil {
			t.balls = make(map[uint64]ballState)
		}
		t.balls[p.Id] = b
		t.Unlock()
		t.publishBall(p, b, false)
		return
	}

	t.Lock()
	b, known := t.balls[p.Id]
	t.Unlock()
	if !known {
		return
	}
	switch sub {
	case 1:
		if len(p.Msg) < 5 {
			return
		}
		left, ok := p.Msg[4].Data().(float32)
		if !ok {
			return
		}
		// Hits are told only as the share left; a tick may hold two of them.
		hits := int(math.Round((float64(left) - ballEmpty) / (1 - ballEmpty) * float64(b.total)))
		hits = min(b.total, max(0, hits))
		if hits == b.left {
			return
		}
		b.left = hits
		t.Lock()
		t.balls[p.Id] = b
		t.Unlock()
		t.publishBall(p, b, false)
	case 100:
		t.Lock()
		delete(t.balls, p.Id)
		t.Unlock()
		t.publishBall(p, b, true)
	}
}

func (t *eventPublisher) handleRoomMark(p *packet.GamePacket) {
	kind, ok := intElem(p.Msg, 0)
	sub, ok2 := intElem(p.Msg, 1)
	if !ok || !ok2 || kind != roomMarkKind || sub != 0 {
		return
	}
	if name, ok := msgString(p, 3); !ok || name != roomMarkName {
		return
	}
	t.publish(&event.EventFieldMark{
		EventBase: event.EventBase{EventId: event.EventIdFieldMark, At: p.At.Unix(), Id: strconv.FormatUint(p.Id, 10)},
		Kind:      "room",
		State:     "on",
		Ms:        p.At.UnixMilli(),
	})
}

func (t *eventPublisher) handleRumble(p *packet.GamePacket) {
	category, ok := intElem(p.Msg, 0)
	motion, ok2 := intElem(p.Msg, 1)
	if !ok || !ok2 || category != rumbleCategory || motion != rumbleMotion {
		return
	}
	t.publish(&event.EventFieldMark{
		EventBase: event.EventBase{EventId: event.EventIdFieldMark, At: p.At.Unix(), Id: strconv.FormatUint(p.Id, 10)},
		Kind:      "rock",
		State:     "soon",
		Ms:        p.At.UnixMilli(),
	})
}
