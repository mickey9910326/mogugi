package app

import (
	"slices"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// clientOption is what is used of a character's last 0x5BEB. The game does not
// send it again when the same character logs in without a restart.
type clientOption struct {
	circles     *packet.MagicCircleSets // nil = not read
	circlesRead recordRead
	extraSets   map[int]packet.ExtraSetOption // nil = not read
	ticksRead   recordRead
	tools       []uint64 // the switch items they belong to; nil = no snapshot since
}

// handleClientOption keeps the settings of the login. Later changes in the
// game's window reach the server only, so these stay as of then.
func (t *eventPublisher) handleClientOption(p *packet.GamePacket) {
	if len(p.Msg) == 0 || p.Msg[0].Type() != packet.MessageElemTypeLong {
		return
	}
	id := p.Msg[0].Data().(uint64)
	at := p.At.Unix()
	_, circles, circlesErr := packet.ParseMagicCircleSets(p.Msg)
	_, sets, setsErr := packet.ParseExtraSetOptions(p.Msg)
	t.Lock()
	o := t.clientOptions[id]
	if circlesErr == nil {
		o.circles, o.circlesRead = &circles, recordRead{at: at}
		t.saveRecord(characterKey(id), recordCircles, at, circles)
	} else {
		itemLogger.Printf("magic circle sets: %v", circlesErr)
		o.circlesRead.failed = true
	}
	if setsErr == nil {
		o.extraSets, o.tools, o.ticksRead = sets, nil, recordRead{at: at}
	} else {
		o.ticksRead.failed = true
	}
	setIn(&t.clientOptions, id, o)
	t.noteTickToolsLocked()
	t.extraTitled = nil // a new login: the set may have been switched elsewhere
	publish := t.ownerItems != nil
	t.Unlock()
	if publish {
		t.publishOwnerEquipment(at)
		t.publishExtraSets(at)
		t.publishOwnerReads(at)
	}
}

// noteTickToolsLocked saves new ticks once the switch items of the owner are
// known: the snapshot comes just before the settings. Caller holds t.Lock.
func (t *eventPublisher) noteTickToolsLocked() {
	o := t.clientOptions[t.ownerId]
	if o.extraSets == nil || o.tools != nil || o.ticksRead.failed || t.ownerItems == nil {
		return
	}
	o.tools = toolEIDs(t.extraSetToolsLocked())
	t.clientOptions[t.ownerId] = o
	t.saveRecord(characterKey(t.ownerId), recordTicks, o.ticksRead.at, savedTicks{Tools: o.tools, Sets: o.extraSets})
}

func toolEIDs(tools []packet.InventoryItem) []uint64 {
	out := make([]uint64, len(tools))
	for i, it := range tools {
		out[i] = it.EID
	}
	return out
}

// extraTicksLocked returns the ticks by set number. Ones that are not of the
// last login count only for the same switch items. Caller holds t.Lock.
func (t *eventPublisher) extraTicksLocked() (map[int]packet.ExtraSetOption, *event.ReadState) {
	o := t.clientOptions[t.ownerId]
	read := o.ticksRead
	if (read.saved || read.failed) && !slices.Equal(o.tools, toolEIDs(t.extraSetToolsLocked())) {
		return nil, recordRead{failed: read.failed}.state()
	}
	return o.extraSets, read.state()
}

// ownerMagicCirclesLocked resolves the sets against the inventory, so no EID
// leaves the backend. Nil until both were read. Caller holds t.Lock.
func (t *eventPublisher) ownerMagicCirclesLocked() *event.OwnerMagicCircles {
	o := t.clientOptions[t.ownerId]
	if t.ownerItems == nil || o.circles == nil {
		return nil
	}
	out := &event.OwnerMagicCircles{At: o.circlesRead.at}
	for s, set := range o.circles {
		for i, eid := range set {
			if eid == 0 {
				continue
			}
			ability, level, _ := packet.MagicCircleAbility(t.ownerItems[eid])
			out.Sets[s][i] = &event.MagicCircle{Ability: ability, Level: level}
		}
	}
	return out
}
