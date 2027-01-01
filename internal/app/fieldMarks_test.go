package app

import (
	"encoding/binary"
	"math"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
	"github.com/mickey9910326/mogugi/lib/util"
)

var markAt = time.UnixMilli(1_700_000_000_123)

func markPacket(op packet.OpCode, id uint64, msg ...packet.IMessageElem) *packet.GamePacket {
	return &packet.GamePacket{At: markAt, Op: op, Id: id, Msg: msg}
}

func eventsOfType[T event.IEvent](p *eventPublisher) []T {
	p.Lock()
	defer p.Unlock()
	var out []T
	for _, e := range p.pendingEvents {
		if v, ok := e.(T); ok {
			out = append(out, v)
		}
	}
	return out
}

func rockAppear(prop uint64, class uint32, x, y float32) *packet.GamePacket {
	b := make([]byte, 24)
	binary.LittleEndian.PutUint32(b, class)
	binary.LittleEndian.PutUint32(b[8:], math.Float32bits(x))
	binary.LittleEndian.PutUint32(b[16:], math.Float32bits(y))
	return markPacket(packet.OpcodePropAppear, 1, packet.NewMessageElemLong(prop), packet.NewMessageElemInt(class),
		packet.NewMessageElemString(""), packet.NewMessageElemBin(b), packet.NewMessageElemString("landing"))
}

func resonance(prop uint64, flag uint8, name string) *packet.GamePacket {
	return markPacket(packet.OpcodeEffect2, prop, packet.NewMessageElemInt(457), packet.NewMessageElemLong(0),
		packet.NewMessageElemByte(flag), packet.NewMessageElemString("stance"), packet.NewMessageElemString(name))
}

func propGone(prop uint64) *packet.GamePacket {
	return markPacket(packet.OpcodePropDisappear, 1, packet.NewMessageElemLong(prop))
}

func markStates(p *eventPublisher) []string {
	var out []string
	for _, e := range eventsOfType[*event.EventFieldMark](p) {
		out = append(out, e.State)
	}
	return out
}

func performProp(prop uint64, scored uint8, start, performer uint64) *packet.GamePacket {
	msg := []packet.IMessageElem{packet.NewMessageElemLong(prop), packet.NewMessageElemInt(45528)}
	for len(msg) < 32 {
		msg = append(msg, packet.NewMessageElemInt(0))
	}
	msg[10] = packet.NewMessageElemByte(scored)
	msg[23] = packet.NewMessageElemLong(start)
	msg[27] = packet.NewMessageElemLong(performer)
	return markPacket(packet.OpcodePropAppear, 1, msg...)
}

func TestPerformanceStartAndStop(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(performProp(5, 0, 0, 77)) // improvised
	p.handlePacket(propGone(5))
	p.handlePacket(performProp(5, 1, 0, 77))
	p.handlePacket(propGone(5))
	p.handlePacket(propGone(5))

	got := eventsOfType[*event.EventCastStart](p)
	if len(got) != 2 || got[0].Id != "77" || got[0].SkillId != 10003 || got[0].Ms != markAt.UnixMilli() || got[0].Stop || !got[1].Stop || got[1].Id != "77" {
		t.Fatalf("got %+v", got)
	}
}

func TestPerformanceAlreadyUnderWay(t *testing.T) {
	p := newEventPublisherForTest(t)
	const offset = 2000
	p.clock.observeNow(markAt.UnixMilli(), markAt.UnixMilli()+offset)
	zero := uint64(1 - util.MabiTimeUnixMilli(1)) // server time of the Unix epoch
	for _, age := range []int64{4000, 300} {
		p.handlePacket(performProp(5, 1, zero+uint64(markAt.UnixMilli()+offset-age), 77))
	}
	got := eventsOfType[*event.EventCastStart](p)
	if len(got) != 2 || got[0].Ms != markAt.UnixMilli()-4000 || got[1].Ms != markAt.UnixMilli() {
		t.Fatalf("got %+v", got)
	}
}

func TestRallyOfTheLocalPlayerIsACast(t *testing.T) {
	p := newEventPublisherForTest(t)
	for _, skill := range []uint16{46004, 58014} {
		p.handleSkillPrepareStart(prepareStartPacket(t, skill, packet.Message{packet.NewMessageElemInt(0)}))
	}
	got := eventsOfType[*event.EventCastStart](p)
	if len(got) != 1 || got[0].Id != "999" || got[0].SkillId != 58014 || got[0].Stop {
		t.Fatalf("got %+v", got)
	}
}

func TestWaveCastStartAndEnd(t *testing.T) {
	p := newEventPublisherForTest(t)
	for _, sub := range []packet.IMessageElem{packet.NewMessageElemInt(1), packet.NewMessageElemInt(3), packet.NewMessageElemByte(2)} {
		p.handlePacket(markPacket(packet.OpcodeEffect2, 77, packet.NewMessageElemInt(778), sub))
	}

	got := eventsOfType[*event.EventCastStart](p)
	if len(got) != 2 || got[0].Stop || !got[1].Stop || got[0].Id != "77" || got[1].SkillId != 59005 {
		t.Fatalf("got %+v", got)
	}
}

func TestRockClocks(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(rockAppear(1, 49205, 25156, 41145))
	p.handlePacket(rockAppear(2, 49205, 29556, 36745))
	p.handlePacket(rockAppear(3, 49205, 25156, 32345))
	p.handlePacket(rockAppear(4, 49205, 20756, 36745))
	p.handlePacket(rockAppear(5, 49205, 27000, 38000)) // a lone fragment
	p.handlePacket(rockAppear(6, 49205, 28267, 39856)) // 4400 away, but diagonal
	p.handlePacket(rockAppear(7, 40000, 25156, 41145)) // another class

	var clocks []int
	for _, e := range eventsOfType[*event.EventFieldMark](p) {
		if e.Kind != "rock" || e.State != "on" {
			t.Fatalf("got %+v", e)
		}
		clocks = append(clocks, e.Clock)
	}
	if want := []int{12, 3, 6, 9}; !slices.Equal(clocks, want) {
		t.Fatalf("clocks %v, want %v", clocks, want)
	}
}

func TestRockResonanceAndGone(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(rockAppear(1, 49205, 25156, 41145))
	p.handlePacket(resonance(1, 0, "BT_VE_E4_Warning"))
	p.handlePacket(resonance(1, 1, "BT_VE_E4_Warning"))
	p.handlePacket(resonance(1, 0, "BT_VE_E5_Warning"))
	p.handlePacket(resonance(1, 1, "BT_VE_E5_Warning"))
	p.handlePacket(resonance(1, 1, "BT_VE_E4_Warning")) // late, stays done
	p.handlePacket(resonance(2, 0, "BT_VE_E4_Warning")) // not a rock
	p.handlePacket(propGone(1))
	p.handlePacket(propGone(1))

	if want := []string{"on", "lit", "on", "done", "gone"}; !slices.Equal(markStates(p), want) {
		t.Fatalf("states %v, want %v", markStates(p), want)
	}
}

func TestReusedPropIdIsForgotten(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(rockAppear(1, 49205, 25156, 41145))
	p.handlePacket(rockAppear(1, 40000, 100, 100))
	p.handlePacket(resonance(1, 0, "BT_VE_E4_Warning"))
	p.handlePacket(propGone(1))

	if want := []string{"on"}; !slices.Equal(markStates(p), want) {
		t.Fatalf("states %v, want %v", markStates(p), want)
	}
}

func orbPacket() *packet.GamePacket {
	msg := []packet.IMessageElem{packet.NewMessageElemInt(905), packet.NewMessageElemInt(1),
		packet.NewMessageElemFloat(500), packet.NewMessageElemInt(5000), packet.NewMessageElemInt(3)}
	for i, pos := range [][2]float32{{27156, 36745}, {24156, 38477}, {24156, 35013}} {
		msg = append(msg, packet.NewMessageElemFloat(pos[0]), packet.NewMessageElemFloat(pos[1]),
			packet.NewMessageElemLong(uint64(501+i)))
	}
	return markPacket(packet.OpcodeEffect2, 500, msg...)
}

func TestOrbsAndTheirLife(t *testing.T) {
	p := newEventPublisherForTest(t)
	// 501 appeared and reported life before the 905; 502 only reports after.
	p.applyEntityAppear(&packet.EntityInfo{Id: 501, Name: "orb", RaceId: 7616}, markAt)
	p.handlePacket(statUpdatePublicPacket(501, 1000, 2000))
	p.handlePacket(orbPacket())
	p.handlePacket(statUpdatePublicPacket(502, 900, 2000))

	marks := eventsOfType[*event.EventFieldMark](p)
	if len(marks) != 3 {
		t.Fatalf("got %d marks", len(marks))
	}
	for i, want := range []int{3, 11, 7} {
		if marks[i].Kind != "orb" || marks[i].State != "on" || marks[i].Clock != want || marks[i].Id != strconv.Itoa(501+i) {
			t.Errorf("mark %d = %+v, want clock %d", i, marks[i], want)
		}
	}
	lives := eventsOfType[*event.EventEntityLife](p)
	if len(lives) != 2 || lives[0].Id != "501" || lives[1].Id != "502" {
		t.Fatalf("lives %+v", lives)
	}
	var seeded bool
	for _, e := range p.snapshotEvents(false) {
		if l, ok := e.(*event.EventEntityLife); ok && l.Id == "501" && l.Life == 1000 {
			seeded = true
		}
	}
	if !seeded {
		t.Error("late client gets no orb life")
	}
}

func ballTick(boss uint64, absorbed uint8, left float32) *packet.GamePacket {
	return markPacket(packet.OpcodeEffect2, boss, packet.NewMessageElemInt(898), packet.NewMessageElemShort(1),
		packet.NewMessageElemByte(absorbed), packet.NewMessageElemInt(505), packet.NewMessageElemFloat(left))
}

func ballStart(boss uint64, capMs uint32) *packet.GamePacket {
	f := packet.NewMessageElemFloat
	return markPacket(packet.OpcodeEffect2, boss, packet.NewMessageElemInt(898), packet.NewMessageElemShort(0),
		f(25853), f(38826), f(-1.67), f(150), f(1500), packet.NewMessageElemInt(capMs), packet.NewMessageElemInt(3), packet.NewMessageElemInt(300))
}

func TestLightningBall(t *testing.T) {
	p := newEventPublisherForTest(t)
	end := markPacket(packet.OpcodeEffect2, 7, packet.NewMessageElemInt(898), packet.NewMessageElemShort(100), packet.NewMessageElemByte(0))
	for _, pk := range []*packet.GamePacket{
		ballTick(7, 1, 0.5), // its start was missed
		ballStart(7, 15000), ballTick(7, 0, 1), ballTick(7, 1, 0.92), ballTick(7, 0, 0.92), ballTick(7, 1, 0.2), end, end,
	} {
		p.handlePacket(pk)
	}
	var got []event.EventLightningBall
	for _, e := range eventsOfType[*event.EventLightningBall](p) {
		if e.Id != "7" || e.EndMs != markAt.UnixMilli()+15000 {
			t.Errorf("ball %+v", e)
		}
		got = append(got, event.EventLightningBall{Left: e.Left, Total: e.Total, Gone: e.Gone})
	}
	want := []event.EventLightningBall{{Left: 8, Total: 8}, {Left: 7, Total: 8}, {Left: 0, Total: 8}, {Left: 0, Total: 8, Gone: true}}
	if !slices.Equal(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestLightningBallCountsEveryHit(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(ballStart(7, 20000))
	for _, left := range []float32{0.92, 0.84, 0.76, 0.68, 0.52, 0.44, 0.36, 0.28, 0.2} { // one tick holds two
		p.handlePacket(ballTick(7, 1, left))
	}
	var got []int
	for _, e := range eventsOfType[*event.EventLightningBall](p) {
		if e.Total != 10 {
			t.Errorf("ball %+v", e)
		}
		got = append(got, e.Left)
	}
	if want := []int{10, 9, 8, 7, 6, 4, 3, 2, 1, 0}; !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestRoomMark(t *testing.T) {
	p := newEventPublisherForTest(t)
	mark := func(sub uint32, name string) *packet.GamePacket {
		return markPacket(packet.OpcodeEffect2, 7, packet.NewMessageElemInt(226), packet.NewMessageElemInt(sub),
			packet.NewMessageElemString("stance"), packet.NewMessageElemString(name))
	}
	p.handlePacket(mark(0, "fx_E_obj_explosion_b"))
	p.handlePacket(mark(0, "VT_ER_E2_01"))
	p.handlePacket(mark(1, "VT_ER_E2_01"))
	marks := eventsOfType[*event.EventFieldMark](p)
	if len(marks) != 1 || marks[0].Kind != "room" || marks[0].Id != "7" || marks[0].Ms != markAt.UnixMilli() {
		t.Errorf("marks %+v", marks)
	}
}

func TestRumble(t *testing.T) {
	p := newEventPublisherForTest(t)
	motion := func(category, n uint32) *packet.GamePacket {
		return markPacket(packet.OpcodeStageMotion, 9, packet.NewMessageElemInt(category), packet.NewMessageElemInt(n),
			packet.NewMessageElemByte(0), packet.NewMessageElemShort(0), packet.NewMessageElemShort(0))
	}
	p.handlePacket(motion(280, 13))
	p.handlePacket(motion(279, 8))
	p.handlePacket(motion(279, 13))
	marks := eventsOfType[*event.EventFieldMark](p)
	if len(marks) != 1 || marks[0].State != "soon" || marks[0].Id != "9" || marks[0].Ms != markAt.UnixMilli() {
		t.Errorf("marks %+v", marks)
	}
}
