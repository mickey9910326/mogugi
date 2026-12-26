package app

import (
	"database/sql"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// dollCondition is the condition that carries the bonus of the summoned dolls.
const dollCondition = 471

// dollBagIds are the items that summon dolls, from the game data. Nil = not
// known: only the item table tells them from other bags.
var dollBagIds map[uint32]bool

// readDollBags returns nil when the game data has no such table. The file is
// not kept open, as an update replaces it.
func readDollBags(dir string) map[uint32]bool {
	db, err := openReadOnly(filepath.Join(dir, gameDataDbFile))
	if err != nil {
		logger.Printf("doll bags: %v", err)
		return nil
	}
	defer db.Close()
	ids, err := queryDollBags(db)
	if err != nil {
		logger.Printf("doll bags: %v", err)
		return nil
	}
	return ids
}

func queryDollBags(db *sql.DB) (map[uint32]bool, error) {
	rows, err := db.Query("SELECT item_id FROM gd_doll_bag")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := map[uint32]bool{}
	for rows.Next() {
		var id uint32
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids[id] = true
	}
	return ids, rows.Err()
}

// handleSummonAppear keeps which bag each doll of the owner came out of.
func (t *eventPublisher) handleSummonAppear(p *packet.GamePacket) {
	doll, bag, ok := packet.ParseDollSummon(p.Msg)
	t.Lock()
	defer t.Unlock()
	if ok && p.Id != 0 && p.Id == t.ownerId {
		setIn(&t.dolls, doll, bag)
		t.dollsChangedAt = p.At
	}
}

func (t *eventPublisher) handleSummonDisappear(p *packet.GamePacket) {
	if len(p.Msg) < 1 || p.Msg[0].Type() != packet.MessageElemTypeLong {
		return
	}
	doll := p.Msg[0].Data().(uint64)
	t.Lock()
	defer t.Unlock()
	if _, ok := t.dolls[doll]; ok && p.Id == t.ownerId {
		delete(t.dolls, doll)
		t.dollsChangedAt = p.At
	}
}

func (t *eventPublisher) dropOwnerDollsLocked() {
	t.dolls, t.lastDolls = nil, nil
	t.dollsChangedAt = time.Time{}
}

// ownerDollsLocked has null dolls when the bags are not known. Caller holds t.Lock.
func (t *eventPublisher) ownerDollsLocked(at int64) *event.EventOwnerDolls {
	e := &event.EventOwnerDolls{EventBase: event.EventBase{EventId: event.EventIdOwnerDolls, At: at, Id: strconv.FormatUint(t.ownerId, 10)}}
	if t.ownerItems == nil || dollBagIds == nil {
		return e
	}
	owned := []uint32{}
	for _, it := range t.ownerItems {
		if dollBagIds[it.ItemID] {
			owned = append(owned, it.ItemID)
		}
	}
	slices.Sort(owned)
	e.Dolls = &event.OwnerDolls{Owned: owned, Active: t.activeDollBagsLocked()}
	return e
}

// activeDollBagsLocked is null when it is not known which bags are out.
func (t *eventPublisher) activeDollBagsLocked() []uint32 {
	if len(t.dolls) == 0 {
		if _, out := t.ownerConds[dollCondition]; out || t.ownerConds == nil {
			return nil
		}
	}
	active, seen := []uint32{}, map[uint64]bool{}
	for _, eid := range t.dolls {
		if seen[eid] {
			continue
		}
		seen[eid] = true
		it, ok := t.ownerItems[eid]
		if !ok {
			return nil
		}
		active = append(active, it.ItemID)
	}
	slices.Sort(active)
	return active
}

// bagOutLocked tells whether dolls of this bag are out.
func (t *eventPublisher) bagOutLocked(bag uint64) bool {
	for _, eid := range t.dolls {
		if eid == bag {
			return true
		}
	}
	return false
}

// publishOwnerDolls sends the bags unless they are the same as last time;
// nothing before the first snapshot.
func (t *eventPublisher) publishOwnerDolls(at int64) {
	t.Lock()
	t.dollsChangedAt = time.Time{}
	e := t.ownerDollsLocked(at)
	if e.Dolls == nil || reflect.DeepEqual(e.Dolls, t.lastDolls) {
		t.Unlock()
		return
	}
	t.lastDolls = e.Dolls
	t.Unlock()
	t.publish(e)
}

// settleOwnerDolls publishes a change once its burst is over: a recall ends
// the dolls one by one, and the condition after them.
func (t *eventPublisher) settleOwnerDolls(now time.Time) {
	t.Lock()
	due := !t.dollsChangedAt.IsZero() && now.Sub(t.dollsChangedAt) >= extraSetsSettle
	t.Unlock()
	if due {
		t.publishOwnerDolls(now.Unix())
	}
}
