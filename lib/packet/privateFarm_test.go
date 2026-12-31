package packet

import (
	"errors"
	"testing"
)

// farmMessage builds a 0xAA99 body: 19 header elements, 23 per facility, 2 at the end.
func farmMessage(owner uint64, items ...FarmItem) Message {
	b, i, l, s := NewMessageElemByte(0), NewMessageElemInt(0), NewMessageElemLong(0), NewMessageElemString("")
	msg := Message{
		NewMessageElemByte(1), NewMessageElemShort(0), l, NewMessageElemLong(77), NewMessageElemLong(owner),
		i, i, i, l, NewMessageElemString("farm"), NewMessageElemShort(9), NewMessageElemShort(617), b,
		NewMessageElemString("owner"), i, i, l, i, NewMessageElemInt(uint32(len(items))),
	}
	for _, it := range items {
		msg = append(msg, l, NewMessageElemLong(77), NewMessageElemInt(it.FacilityId), s, i, i, b,
			i, i, i, i, i, i, i, i, i, l, l, l, NewMessageElemString(it.Metadata), i, b, i)
	}
	return append(msg, b, i)
}

func TestParsePrivateFarm(t *testing.T) {
	items := []FarmItem{{FacilityId: 57, Metadata: "COMPLT:b:true;"}, {FacilityId: 58, Metadata: "EST:1:5;"}}
	f, err := ParsePrivateFarm(farmMessage(42, items...))
	if err != nil {
		t.Fatal(err)
	}
	if f.OwnerId != 42 || len(f.Items) != 2 || f.Items[0] != items[0] || f.Items[1] != items[1] {
		t.Errorf("farm = %+v", f)
	}
}

func TestParsePrivateFarm_Empty(t *testing.T) {
	f, err := ParsePrivateFarm(farmMessage(42))
	if err != nil || f.Items == nil || len(f.Items) != 0 {
		t.Errorf("farm = %+v, err = %v; want an empty item list", f, err)
	}
}

func TestParsePrivateFarm_RejectsOtherShapes(t *testing.T) {
	good := farmMessage(42, FarmItem{FacilityId: 57})
	wrongType := append(Message(nil), good...)
	wrongType[19+2] = NewMessageElemString("x")
	hugeCount := append(Message(nil), good...)
	hugeCount[18] = NewMessageElemInt(0xFFFFFFFF)
	for name, msg := range map[string]Message{
		"nil": nil, "short header": good[:10], "truncated": good[:len(good)-1],
		"extra":      append(append(Message(nil), good...), NewMessageElemInt(0)),
		"wrong type": wrongType, "huge count": hugeCount,
	} {
		if _, err := ParsePrivateFarm(msg); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}

func TestParsePrivateFarm_OnAnotherChannel(t *testing.T) {
	b, s := NewMessageElemByte, NewMessageElemString
	if _, err := ParsePrivateFarm(Message{b(0), b(41), b(0), s("abcdefgh")}); !errors.Is(err, ErrFarmElsewhere) {
		t.Errorf("err = %v, want ErrFarmElsewhere", err)
	}
	if _, err := ParsePrivateFarm(Message{b(0), b(41), b(0), b(0)}); err == nil || errors.Is(err, ErrFarmElsewhere) {
		t.Errorf("other short shape: err = %v, want a plain error", err)
	}
}
