package app

import (
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// comboCardPocket holds the combo cards (連續技能卡片). They are not worn, so it
// is no equipPocket. See iruneko knowledge/itemrecord/itemrecord-metadata.md.
const comboCardPocket = 41

// Numbers of steps a card can have.
const minComboSteps, maxComboSteps = 4, 6

// ownerComboCardLocked returns the steps of the card in use: empty when none
// is, nil when it could not be read. Caller holds t.Lock.
func (t *eventPublisher) ownerComboCardLocked() []event.ComboCardStep {
	var latest time.Time
	var eid uint64
	var card map[string]string
	for _, it := range t.ownerItems {
		if it.Pocket != comboCardPocket {
			continue
		}
		keys := metadataValues(it.Metadata)
		text, ok := keys["ACTIVATED"]
		if !ok {
			continue
		}
		// Two can have a time for a moment during a switch; the EID settles a tie.
		at, _ := time.Parse("2006.1.2 15.4.5", text)
		if card == nil || at.After(latest) || (at.Equal(latest) && it.EID > eid) {
			card, latest, eid = keys, at, it.EID
		}
	}
	if card == nil {
		return []event.ComboCardStep{}
	}
	return comboSteps(card)
}

// comboSteps reads the steps of a card; one that is missing or wrong makes the
// whole card unread. The keys come in any order, and not all cards have a total.
func comboSteps(keys map[string]string) []event.ComboCardStep {
	n := 0
	for key := range keys {
		if strings.HasSuffix(key, "_skill") {
			n++
		}
	}
	if n < minComboSteps || n > maxComboSteps {
		return nil
	}
	steps := make([]event.ComboCardStep, n)
	for i := range steps {
		prefix := strconv.Itoa(i)
		skill, err := strconv.Atoi(keys[prefix+"_skill"])
		if err != nil || skill == 0 || skill < math.MinInt16 || skill > math.MaxUint16 {
			return nil
		}
		bonus, err := strconv.ParseUint(keys[prefix+"_bonus"], 10, 16)
		if err != nil {
			return nil
		}
		// The skill is a signed Short: -30527 is 35009.
		steps[i] = event.ComboCardStep{Skill: uint16(skill), Bonus: uint16(bonus)}
	}
	return steps
}

// metadataValues splits the KEY:type:value; text of an item.
func metadataValues(metadata string) map[string]string {
	out := map[string]string{}
	for _, tok := range strings.Split(metadata, ";") {
		if parts := strings.SplitN(tok, ":", 3); len(parts) == 3 {
			out[parts[0]] = parts[2]
		}
	}
	return out
}

// handleWeaponSet keeps the weapon set a character switched to: the stats only
// carry it in a snapshot. The owner may become known later.
func (t *eventPublisher) handleWeaponSet(p *packet.GamePacket) {
	if len(p.Msg) == 0 || p.Msg[0].Type() != packet.MessageElemTypeByte {
		return
	}
	set := p.Msg[0].Data().(uint8)
	t.Lock()
	st := t.statTables[p.Id]
	if set > 1 || st == nil {
		t.Unlock()
		return
	}
	st[packet.StatWeaponSet] = float64(set)
	var stats *event.EventOwnerStats
	if p.Id == t.ownerId {
		stats = t.ownerStatsIfChangedLocked(p.At.Unix())
	}
	t.Unlock()
	if stats != nil {
		t.publish(stats)
	}
}
