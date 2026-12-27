package packet

import (
	"reflect"
	"testing"
)

func shorts(values ...uint16) Message {
	msg := Message{}
	for _, v := range values {
		msg = append(msg, NewMessageElemShort(v))
	}
	return msg
}

// chartElems is the component as sent: per chart the nine skills with their
// slots; fill gives the effect id of a slot.
func chartElems(charts int, fill func(chart, skill, slot int) uint16) Message {
	msg := shorts(uint16(charts))
	for c := range charts {
		msg = append(msg, shorts(uint16(len(astrologySlots)))...)
		for s, k := range astrologySlots {
			msg = append(msg, shorts(k.skill, uint16(k.slots))...)
			for i := range k.slots {
				msg = append(msg, NewMessageElemShort(fill(c, s, i)))
			}
		}
	}
	return msg
}

func TestStarCharts(t *testing.T) {
	msg := chartElems(4, func(c, s, i int) uint16 {
		if c == 1 && (s == 0 || s == 7) {
			return uint16(10*s + i)
		}
		return 0
	})
	w := &profileWalker{msg: msg}
	got := w.starCharts()
	want := [][]uint16{{0, 1, 2, 3}, make([]uint16, 7), make([]uint16, 6), make([]uint16, 7), make([]uint16, 7),
		make([]uint16, 7), make([]uint16, 7), {70, 71, 72}, make([]uint16, 5)}
	if len(got) != 4 || got[0] != nil || got[2] != nil || got[3] != nil || !reflect.DeepEqual(got[1], want) {
		t.Fatalf("charts = %v", got)
	}
	if w.err != nil || w.i != len(msg) {
		t.Errorf("walker at %d of %d, err %v", w.i, len(msg), w.err)
	}

	none := func(int, int, int) uint16 { return 0 }
	if got := (&profileWalker{msg: chartElems(4, none)}).starCharts(); len(got) != 4 || got[0] != nil {
		t.Errorf("no charts = %v, want four empty ones", got)
	}
	// Another layout is unread, but still walked for what comes after it.
	w = &profileWalker{msg: chartElems(3, none)}
	if got := w.starCharts(); got != nil || w.err != nil || w.i != len(w.msg) {
		t.Errorf("three charts = %v, err %v at %d", got, w.err, w.i)
	}
	other := chartElems(4, none)
	other[2] = NewMessageElemShort(27207)
	if got := (&profileWalker{msg: other}).starCharts(); got != nil {
		t.Errorf("another skill = %v, want unread", got)
	}
	if got := (&profileWalker{msg: msg[:200]}).starCharts(); got != nil {
		t.Errorf("cut short = %v, want unread", got)
	}
}

// The charts must not take the sections before them along.
func TestParseOwnerProfile_ChartsUnreadKeepTheRest(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(msg)
	if err != nil || p.MultiClass == nil || p.Charts != nil {
		t.Fatalf("err %v multiClass %v charts %v", err, p.MultiClass, p.Charts)
	}
	full := append(append(Message{}, msg...), NewMessageElemByte(0))
	full = append(full, chartElems(4, func(c, _, _ int) uint16 { return uint16(c) })...)
	// The runes after it are cut off here.
	p, err = ParseOwnerProfile(full)
	if err != nil || p.MultiClass == nil || p.Ogham != nil {
		t.Fatalf("err %v multiClass %v ogham %v", err, p.MultiClass, p.Ogham)
	}
	if len(p.Charts) != 4 || p.Charts[0] != nil || p.Charts[3][8][4] != 3 {
		t.Errorf("charts = %v", p.Charts)
	}
}

func TestParseCards(t *testing.T) {
	deck := func(first uint8, ids ...uint16) Message {
		return append(Message{NewMessageElemByte(first)}, shorts(ids...)...)
	}
	if got, ok := ParseCardDeck(deck(1, 22, 21, 22, 0, 6)); !ok || !reflect.DeepEqual(got, []uint16{22, 21, 22, 0, 6}) {
		t.Errorf("deck = %v %v", got, ok)
	}
	if got, ok := ParseCardDeck(deck(1, 0, 0, 0, 0, 0)); !ok || len(got) != 5 {
		t.Errorf("empty deck = %v %v", got, ok)
	}
	for _, bad := range []Message{nil, deck(1, 1, 2, 3, 4), deck(1, 1, 2, 3, 4, 5, 6), deck(1, 1, 2, 3, 4, 23), shorts(1, 1, 2, 3, 4, 5)} {
		if got, ok := ParseCardDeck(bad); ok || got != nil {
			t.Errorf("bad deck read as %v", got)
		}
	}

	levels, want := shorts(22), []uint16{}
	for id := uint16(1); id <= 22; id++ {
		levels = append(levels, shorts(id, id+5)...)
		want = append(want, id+5)
	}
	if got, ok := ParseCardLevels(levels); !ok || !reflect.DeepEqual(got, want) {
		t.Errorf("levels = %v %v", got, ok)
	}
	swapped := append(Message{}, levels...)
	swapped[1], swapped[3] = swapped[3], swapped[1]
	for _, bad := range []Message{nil, levels[:44], append(append(Message{}, levels...), shorts(1)...), swapped} {
		if got, ok := ParseCardLevels(bad); ok || got != nil {
			t.Errorf("bad levels read as %v", got)
		}
	}

	if n, ok := ParseActiveChart(shorts(3)); !ok || n != 3 {
		t.Errorf("active = %d %v", n, ok)
	}
	for _, bad := range []Message{nil, shorts(4), shorts(1, 1), {NewMessageElemByte(1)}} {
		if _, ok := ParseActiveChart(bad); ok {
			t.Errorf("bad active chart accepted: %v", bad)
		}
	}
}
