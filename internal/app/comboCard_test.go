package app

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const (
	fourSteps = "0_skill:2:22011;0_bonus:4:0;1_skill:2:22012;1_bonus:4:10;2_skill:2:22013;2_bonus:4:12;3_skill:2:22014;3_bonus:4:20;"
	inUse     = "ACTIVATED:s:2026.12.1 9.05.6;"
)

func comboCardOf(items ...packet.InventoryItem) []event.ComboCardStep {
	p := newTestPublisher()
	p.setOwnerItemsLocked(items)
	return p.ownerEquipmentEventLocked(1).ComboCard
}

func TestOwnerComboCard_Steps(t *testing.T) {
	four := []event.ComboCardStep{{Skill: 22011}, {Skill: 22012, Bonus: 10}, {Skill: 22013, Bonus: 12}, {Skill: 22014, Bonus: 20}}
	five := append(four[:4:4], event.ComboCardStep{Skill: 35009, Bonus: 29}) // sent as -30527
	six := append(five[:5:5], event.ComboCardStep{Skill: 54103, Bonus: 30})
	fiveText := fourSteps + "4_skill:2:-30527;4_bonus:4:29;"
	for _, c := range []struct {
		name, metadata string
		want           []event.ComboCardStep
	}{
		{"4 steps", fourSteps + inUse, four},
		{"5 steps, one above 32767", inUse + fiveText, five},
		{"6 steps", fiveText + "total:4:6;" + inUse + "5_skill:2:-11433;5_bonus:4:30;IMCO:s:0,1,2;", six},
		{"any order of keys", "3_bonus:4:20;1_skill:2:22012;2_bonus:4:12;" + inUse + "0_skill:2:22011;3_skill:2:22014;1_bonus:4:10;2_skill:2:22013;0_bonus:4:0;", four},
		{"3 steps", strings.Split(fourSteps, "3_skill")[0] + inUse, nil},
		{"7 steps", fiveText + "5_skill:2:1;5_bonus:4:1;6_skill:2:1;6_bonus:4:1;" + inUse, nil},
		{"a missing step", strings.Replace(fiveText, "2_skill:2:22013;", "", 1) + inUse, nil},
		{"a step without its bonus", strings.Replace(fourSteps, "2_bonus:4:12;", "", 1) + inUse, nil},
		{"a bonus that is no number", strings.Replace(fourSteps, "2_bonus:4:12;", "2_bonus:4:x;", 1) + inUse, nil},
		{"a negative bonus", strings.Replace(fourSteps, "2_bonus:4:12;", "2_bonus:4:-12;", 1) + inUse, nil},
		{"skill 0", strings.Replace(fourSteps, "22013", "0", 1) + inUse, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			got := comboCardOf(packet.InventoryItem{EID: 1, ItemID: 99997, Pocket: 41, Metadata: c.metadata})
			if !reflect.DeepEqual(got, c.want) {
				t.Errorf("card = %+v, want %+v", got, c.want)
			}
		})
	}
}

func TestOwnerComboCard_PicksTheOneInUse(t *testing.T) {
	card := func(eid uint64, pocket uint32, first, at string) packet.InventoryItem {
		return packet.InventoryItem{EID: eid, Pocket: pocket, Metadata: strings.Replace(fourSteps, "22011", first, 1) + at}
	}
	got := comboCardOf(card(1, 41, "1", ""), card(2, 41, "2", inUse), card(3, 2, "3", inUse), card(4, 41, "4", "XACTIVATED:s:2026.12.1 9.05.6;"))
	if len(got) != 4 || got[0].Skill != 2 {
		t.Errorf("card = %+v, want that of item 2", got)
	}
	// During a switch both can have a time, which is not padded with zeros.
	got = comboCardOf(card(1, 41, "1", "ACTIVATED:s:2026.12.9 23.59.6;"), card(2, 41, "2", "ACTIVATED:s:2026.12.14 1.2.3;"))
	if len(got) != 4 || got[0].Skill != 2 {
		t.Errorf("card = %+v, want the later one", got)
	}
	// Without a time that tells them apart the pick must still not jump around.
	for range 50 {
		got = comboCardOf(card(1, 41, "1", inUse), card(2, 41, "2", inUse), card(3, 41, "3", inUse))
		if len(got) != 4 || got[0].Skill != 3 {
			t.Fatalf("card = %+v, want that of the highest item", got)
		}
	}
}

func TestOwnerComboCard_NoneInUseIsNotUnread(t *testing.T) {
	p := newTestPublisher()
	text := func() string {
		b, err := json.Marshal(p.ownerEquipmentEventLocked(1))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	if got := text(); !strings.Contains(got, `"ComboCard":null`) {
		t.Errorf("before a snapshot: %s", got)
	}
	p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 1, Pocket: 41, Metadata: fourSteps}})
	if got := text(); !strings.Contains(got, `"ComboCard":[]`) {
		t.Errorf("none in use: %s", got)
	}
}

func TestOwnerComboCard_FollowsTheItems(t *testing.T) {
	const owner = 4503599630022047
	start := time.Now()
	record := func(eid uint64, metadata string) *packet.GamePacket {
		bin80 := make([]byte, 80)
		le.PutUint32(bin80[0:], 41)
		le.PutUint32(bin80[4:], 99997)
		p := ownerItemRecordPacket(packet.OpcodeItemRecordSingle, owner, eid, bin80, make([]byte, 144), metadata)
		p.At = start
		return p
	}
	p := newTestPublisher()
	p.ownerId = owner
	p.setOwnerItemsLocked(nil)
	last := func(events int) []event.ComboCardStep {
		t.Helper()
		evs := ownerEquipmentEvents(p)
		if len(evs) != events {
			t.Fatalf("%d events, want %d", len(evs), events)
		}
		return evs[len(evs)-1].ComboCard
	}

	p.handlePacket(record(1, fourSteps+inUse))
	p.handlePacket(record(1, fourSteps+strings.Replace(inUse, "9.05", "9.06", 1))) // the same steps
	if got := last(1); len(got) != 4 {
		t.Fatalf("activated: %+v", got)
	}
	p.handlePacket(record(1, fourSteps))
	if got := last(2); got == nil || len(got) != 0 {
		t.Fatalf("deactivated: %+v", got)
	}
	p.handlePacket(record(1, fourSteps+inUse))
	last(3)

	// A card that leaves its pocket may come back in the same burst.
	remove := func(at time.Time) *packet.GamePacket {
		return &packet.GamePacket{At: at, Op: packet.OpcodeItemRemove, Id: owner,
			Msg: packet.Message{packet.NewMessageElemLong(1), packet.NewMessageElemInt(41)}}
	}
	later := func(d time.Duration) *packet.GamePacket {
		return &packet.GamePacket{At: start.Add(d), Op: packet.OpCode(1), Id: owner}
	}
	p.handlePacket(remove(start))
	p.handlePacket(record(1, fourSteps+inUse))
	p.handlePacket(later(time.Second))
	last(3)
	p.handlePacket(remove(start.Add(time.Second)))
	p.handlePacket(later(3 * time.Second))
	if got := last(4); got == nil || len(got) != 0 {
		t.Fatalf("removed: %+v", got)
	}
}

func TestOwnerComboCard_MoveOutOfThePocket(t *testing.T) {
	const owner = 4503599630022047
	p := newTestPublisher()
	p.ownerId = owner
	p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 7, Pocket: 41, Metadata: fourSteps + inUse}})
	p.publishOwnerEquipment(1)
	p.handleOwnerItemMove(ownerItemMovePacket(owner, 7, 41, 2, 0, 0))
	evs := ownerEquipmentEvents(p)
	if len(evs) != 2 || len(evs[0].ComboCard) != 4 || len(evs[1].ComboCard) != 0 {
		t.Fatalf("%d events %+v", len(evs), evs)
	}
}

func weaponSetPacket(id uint64, elems ...packet.IMessageElem) *packet.GamePacket {
	return &packet.GamePacket{At: time.Now(), Op: packet.OpcodeWeaponSet, Id: id, Msg: elems}
}

func TestWeaponSet_FollowsTheSwitch(t *testing.T) {
	p := newTestPublisher()
	p.ownerId = 42
	p.handlePacket(weaponSetPacket(42, packet.NewMessageElemByte(1))) // no stats yet: nothing to send
	if n := len(ownerStatsEvents(p)); n != 0 {
		t.Fatalf("before the stats: %d events", n)
	}
	p.handleStatTable(statPacket(42, packet.OpcodeStatUpdatePrivate, uint32(packet.StatStr), 30))
	for i, c := range []struct {
		packet *packet.GamePacket
		events int
		want   uint8
	}{
		{weaponSetPacket(42, packet.NewMessageElemByte(1)), 2, 1},
		{weaponSetPacket(42, packet.NewMessageElemByte(1)), 2, 1},
		{weaponSetPacket(7, packet.NewMessageElemByte(0)), 2, 1}, // another player
		{weaponSetPacket(42, packet.NewMessageElemByte(2)), 2, 1},
		{weaponSetPacket(42), 2, 1},
		{weaponSetPacket(42, packet.NewMessageElemByte(0)), 3, 0},
	} {
		p.handlePacket(c.packet)
		evs := ownerStatsEvents(p)
		if len(evs) != c.events {
			t.Fatalf("step %d: %d events, want %d", i, len(evs), c.events)
		}
		if got := evs[len(evs)-1].Panel.WeaponSet; got == nil || *got != c.want {
			t.Fatalf("step %d: weapon set %v, want %d", i, got, c.want)
		}
	}
}

func TestWeaponSet_KeptUntilTheOwnerIsKnown(t *testing.T) {
	p := newTestPublisher()
	p.handleStatTable(statPacket(42, packet.OpcodeStatUpdatePrivate, uint32(packet.StatStr), 30))
	p.handlePacket(weaponSetPacket(42, packet.NewMessageElemByte(1)))
	if n := len(ownerStatsEvents(p)); n != 0 {
		t.Fatalf("published without an owner: %d events", n)
	}
	p.ownerId = 42
	if e := p.ownerStatsLocked(1); e.Panel.WeaponSet == nil || *e.Panel.WeaponSet != 1 {
		t.Errorf("weapon set = %v, want 1", e.Panel.WeaponSet)
	}
}

func TestComboCardAndWeaponSet_DroppedWithTheirCharacter(t *testing.T) {
	const first, second = 4503599630022047, 4503599630022048
	for name, change := range map[string]func(*eventPublisher){
		"another character": func(p *eventPublisher) { p.setOwnerCharacter(second, "b") },
		"another source":    func(p *eventPublisher) { p.switchReader(nil, "replay", true) },
	} {
		t.Run(name, func(t *testing.T) {
			_, p, _ := sourceFixture(t)
			p.setOwnerCharacter(first, "a")
			p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 1, Pocket: 41, Metadata: fourSteps + inUse}})
			p.handleStatTable(statPacket(first, packet.OpcodeStatUpdatePrivate, uint32(packet.StatStr), 30))
			p.handlePacket(weaponSetPacket(first, packet.NewMessageElemByte(1)))
			p.publishOwnerEquipment(1)
			change(p)
			if e := p.ownerEquipmentEventLocked(2); e.ComboCard != nil {
				t.Errorf("card = %+v, want unread", e.ComboCard)
			}
			if e := p.ownerStatsLocked(2); e != nil {
				t.Errorf("stats = %+v, want none", e.Panel)
			}
		})
	}
}
