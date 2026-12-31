package app

import (
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

func withFarmDataDir(t *testing.T) {
	t.Helper()
	orig := dataDirOverride
	dataDirOverride = t.TempDir()
	t.Cleanup(func() { dataDirOverride = orig })
}

func farmPacket(receiver, owner uint64, at int64, facilities ...uint32) *packet.GamePacket {
	b, i, l, s := packet.NewMessageElemByte(0), packet.NewMessageElemInt(0), packet.NewMessageElemLong(0), packet.NewMessageElemString("")
	h := packet.NewMessageElemShort(0)
	msg := packet.Message{b, h, l, l, packet.NewMessageElemLong(owner), i, i, i, l, s, h, h, b, s, i, i, l, i,
		packet.NewMessageElemInt(uint32(len(facilities)))}
	for _, f := range facilities {
		msg = append(msg, l, l, packet.NewMessageElemInt(f), s, i, i, b,
			i, i, i, i, i, i, i, i, i, l, l, l, packet.NewMessageElemString("EST:1:5;"), i, b, i)
	}
	return &packet.GamePacket{At: time.Unix(at, 0), Op: packet.OpcodePrivateFarm, Id: receiver, Msg: append(msg, b, i)}
}

func lastFarmEvent(p *eventPublisher) *event.EventOwnerFarm {
	var out *event.EventOwnerFarm
	for _, e := range p.pendingEvents {
		if fe, ok := e.(*event.EventOwnerFarm); ok {
			out = fe
		}
	}
	return out
}

func TestOwnerFarm_UnrecordedThenRecordedThenKept(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := newTestPublisher()
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if e := lastFarmEvent(p); e == nil || e.Recorded {
		t.Fatalf("after login = %+v, want an unrecorded farm", e)
	}

	p.handlePrivateFarm(farmPacket(giantOwnerId, giantOwnerId, 1000, 57, 58))
	if e := lastFarmEvent(p); !e.Recorded || e.Count != 2 || e.RecordedAt != 1000 || len(e.Items) != 2 || e.Items[0].FacilityId != 57 {
		t.Fatalf("after entering = %+v, want 2 items at 1000", e)
	}

	q := restart(t)
	q.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if e := lastFarmEvent(q); e == nil || !e.Recorded || e.Count != 2 || e.RecordedAt != 1000 ||
		len(e.Items) != 2 || e.Items[0].FacilityId != 57 {
		t.Errorf("after restart = %+v, want the saved record", e)
	}
}

func TestOwnerFarm_IgnoresOthersFarmBadShapeAndReplay(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := newTestPublisher()
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))

	p.handlePrivateFarm(farmPacket(giantOwnerId, giantOwnerId+1, 1000, 57))
	bad := farmPacket(giantOwnerId, giantOwnerId, 1000, 57)
	bad.Msg = bad.Msg[:len(bad.Msg)-1]
	p.handlePrivateFarm(bad)
	p.SetReadOnly(true)
	p.handlePrivateFarm(farmPacket(giantOwnerId, giantOwnerId, 1000, 57))

	if e := lastFarmEvent(p); e.Recorded {
		t.Errorf("farm = %+v, want unrecorded", e)
	}
	if n := len(restart(t).farms); n != 0 {
		t.Errorf("%d records were saved", n)
	}
}

// A replayed recording must not get today's record; live gets it back with the
// next snapshot.
func TestOwnerFarm_NotSentWhileReplaying(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	newTestPublisher().handlePrivateFarm(farmPacket(giantOwnerId, giantOwnerId, 1000, 57))
	p := restart(t)
	p.SetReadOnly(true)
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if e := lastFarmEvent(p); e != nil || p.ownerFarm != nil {
		t.Fatalf("replay farm = %+v, cached %+v, want none", e, p.ownerFarm)
	}

	p.SetReadOnly(false)
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if e := lastFarmEvent(p); e == nil || !e.Recorded || e.Count != 1 || p.ownerFarm != e {
		t.Errorf("live farm = %+v, want the saved record", e)
	}
}

// Entering the farm before any snapshot still records it under the receiver.
func TestOwnerFarm_RecordedBeforeSnapshotAndPerCharacter(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := newTestPublisher()
	p.handlePrivateFarm(farmPacket(giantOwnerId, giantOwnerId, 1000, 57))
	p.handlePrivateFarm(farmPacket(giantOwnerId+1, giantOwnerId+1, 2000, 57, 58, 59))
	if e := lastFarmEvent(p); e != nil {
		t.Errorf("published %+v before the owner is known", e)
	}
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if e := lastFarmEvent(p); e == nil || e.Count != 1 || e.RecordedAt != 1000 {
		t.Errorf("farm = %+v, want this character's own record", e)
	}
}

// The notice before a channel move is no farm, readable or not.
func TestOwnerFarm_NoticeOfAnotherChannelIsNoFailure(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := newTestPublisher()
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	b := packet.NewMessageElemByte
	p.handlePrivateFarm(&packet.GamePacket{At: time.Unix(900, 0), Op: packet.OpcodePrivateFarm, Id: giantOwnerId,
		Msg: packet.Message{b(0), b(41), b(0), packet.NewMessageElemString("abcdefgh")}})
	p.Lock()
	defer p.Unlock()
	if p.farmFailed {
		t.Error("the notice counts as an unreadable farm")
	}
}

// mogugi started while the game ran: no snapshot has told the character yet.
func TestOwnerFarm_OwnFarmTellsTheCharacter(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	named := func(receiver, owner uint64) *packet.GamePacket {
		f := farmPacket(receiver, owner, 1000, 57, 58)
		f.Msg[13] = packet.NewMessageElemString("甲")
		return f
	}
	p := newTestPublisher()
	p.handlePrivateFarm(named(giantOwnerId, giantOwnerId+1))
	if p.ownerId != 0 {
		t.Fatal("another player's farm set the character")
	}
	p.handlePrivateFarm(named(giantOwnerId, giantOwnerId))
	if e := lastFarmEvent(p); p.ownerId != giantOwnerId || p.ownerName != "甲" || e == nil || !e.Recorded || e.Count != 2 {
		t.Errorf("owner %d %q, farm %+v; want the character and its 2 items", p.ownerId, p.ownerName, e)
	}
}
