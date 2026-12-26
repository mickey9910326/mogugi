package packet

// astrologySlots is the skills of a star chart in the order of the game, with
// their number of slots; 27208 is the chart itself.
var astrologySlots = []struct {
	skill uint16
	slots int
}{{27200, 4}, {27201, 7}, {27202, 6}, {27203, 7}, {27204, 7}, {27205, 7}, {27206, 7}, {27208, 3}, {27210, 5}}

const (
	starChartCount = 4
	deckSize       = 5
	cardCount      = 22 // the cards have the ids 1 to 22
)

// starCharts walks CAstrologistComponent and returns the effect ids by chart,
// skill and slot, nil for an empty chart. Another layout gives nil, but does
// not fail the walk.
func (w *profileWalker) starCharts() [][][]uint16 {
	charts := [][][]uint16{}
	known := true
	w.each(int(w.u16()), func() {
		var chart [][]uint16
		filled := false
		w.each(int(w.u16()), func() {
			skill, slots := w.u16(), []uint16{}
			w.each(int(w.u16()), func() {
				effect := w.u16()
				filled = filled || effect != 0
				slots = append(slots, effect)
			})
			n := len(chart)
			known = known && n < len(astrologySlots) && astrologySlots[n].skill == skill && astrologySlots[n].slots == len(slots)
			chart = append(chart, slots)
		})
		known = known && len(chart) == len(astrologySlots)
		if !filled {
			chart = nil
		}
		charts = append(charts, chart)
	})
	if w.err != nil || !known || len(charts) != starChartCount {
		return nil
	}
	return charts
}

// end reports whether the whole message was read without a failure.
func (w *profileWalker) end() bool { return w.err == nil && w.i == len(w.msg) }

// The three below take the exact shape only: their opcodes move with client
// updates, and another packet must not be read as one of them.

// ParseActiveChart reads 0xAF9A (Short): the star chart in use, 0 is the first.
func ParseActiveChart(msg Message) (uint8, bool) {
	w := &profileWalker{msg: msg}
	n := w.u16()
	if !w.end() || n >= starChartCount {
		return 0, false
	}
	return uint8(n), true
}

// ParseCardDeck reads 0xAF9B (Byte, 5 Shorts): card ids in order, 0 = empty.
func ParseCardDeck(msg Message) ([]uint16, bool) {
	w := &profileWalker{msg: msg}
	w.skip("b")
	deck := make([]uint16, deckSize)
	for i := range deck {
		deck[i] = w.u16()
		if deck[i] > cardCount {
			return nil, false
		}
	}
	if !w.end() {
		return nil, false
	}
	return deck, true
}

// ParseCardLevels reads 0xAF98 (Short count, count x (Short id, Short level)):
// the levels of the cards 1 to 22. Whether 0 means not owned is not known.
func ParseCardLevels(msg Message) ([]uint16, bool) {
	w := &profileWalker{msg: msg}
	if w.u16() != cardCount {
		return nil, false
	}
	levels := make([]uint16, cardCount)
	for i := range levels {
		if int(w.u16()) != i+1 {
			return nil, false
		}
		levels[i] = w.u16()
	}
	if !w.end() {
		return nil, false
	}
	return levels, true
}
