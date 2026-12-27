package app

import (
	"encoding/json"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// savedRecords is what the game sends only at a login or on entering the farm.
// Live ones have a copy in items.db (owner_records), so they outlive the process.
type savedRecords struct {
	clientOptions map[uint64]clientOption // last 0x5BEB by character
	farms         map[uint64]farmRecord   // by character
	accounts      map[uint64]string       // account hash by character, from the login replies
	petLists      map[string]petList      // by account hash
	petLogin      *petLogin               // the last login; nil = none seen
}

// Kinds of owner_records: the pets are of an account, the others of a character.
const (
	recordTicks   = "ticks"
	recordCircles = "circles"
	recordFarm    = "farm"
	recordPets    = "pets"
)

// recordRead tells when a record came. A later one that could not be read
// leaves it in use and marks it as failed.
type recordRead struct {
	at     int64 // 0 = no record
	failed bool
	saved  bool // read by an earlier run
}

func (r recordRead) state() *event.ReadState {
	if r == (recordRead{}) {
		return nil
	}
	return &event.ReadState{At: r.at, Failed: r.failed, Saved: r.saved}
}

// savedTicks is only good for the sets of these switch items: the game numbers
// the sets by them.
type savedTicks struct {
	Tools []uint64                      `json:"tools"`
	Sets  map[int]packet.ExtraSetOption `json:"sets"`
}

func characterKey(id uint64) string { return strconv.FormatUint(id, 10) }

func setIn[K comparable, V any](m *map[K]V, key K, v V) {
	if *m == nil {
		*m = map[K]V{}
	}
	(*m)[key] = v
}

// saveRecord writes one record in the background. A replay saves none.
func (t *eventPublisher) saveRecord(owner, kind string, at int64, v any) {
	if !t.storesItems() {
		return
	}
	data, err := json.Marshal(v)
	if err != nil {
		itemLogger.Printf("save %s: %v", kind, err)
		return
	}
	db := itemDB
	db.later(func() {
		if err := db.saveRecord(owner, kind, at, data); err != nil {
			itemLogger.Printf("save %s: %v", kind, err)
		}
	})
}

// setAccountLocked makes these the characters of the account, and no others.
// Caller holds t.Lock.
func (t *eventPublisher) setAccountLocked(account string, characters []uint64) {
	for id, a := range t.accounts {
		if a == account {
			delete(t.accounts, id)
		}
	}
	for _, id := range characters {
		setIn(&t.accounts, id, account)
	}
	if !t.storesItems() {
		return
	}
	db := itemDB
	db.later(func() {
		if err := db.saveAccount(account, characters); err != nil {
			itemLogger.Printf("save account: %v", err)
		}
	})
}

// loadSavedRecords takes over the records of earlier runs, before any packet
// is handled. Not for a run that only replays.
func (t *eventPublisher) loadSavedRecords() {
	var rows []ownerRecord
	accounts := map[uint64]string{}
	if itemDB != nil {
		var err error
		if rows, accounts, err = itemDB.readRecords(); err != nil {
			itemLogger.Printf("load records: %v", err)
		}
	}
	imported := importFarmFile(itemDB)

	t.Lock()
	defer t.Unlock()
	t.accounts = accounts
	for _, r := range rows {
		if err := t.loadRecordLocked(r); err != nil {
			itemLogger.Printf("load %s record: %v", r.kind, err)
		}
	}
	for id, rec := range imported {
		if rec.At >= t.farms[id].At {
			rec.saved = true
			setIn(&t.farms, id, rec)
		}
	}
}

func (t *eventPublisher) loadRecordLocked(r ownerRecord) error {
	read := recordRead{at: r.at, saved: true}
	if r.kind == recordPets {
		var pets []event.OwnerPet
		if err := json.Unmarshal(r.data, &pets); err != nil {
			return err
		}
		setIn(&t.petLists, r.owner, petList{recordRead: read, pets: append([]event.OwnerPet{}, pets...)})
		return nil
	}
	id, err := strconv.ParseUint(r.owner, 10, 64)
	if err != nil {
		return err
	}
	o := t.clientOptions[id]
	switch r.kind {
	case recordTicks:
		var ticks savedTicks
		if err := json.Unmarshal(r.data, &ticks); err != nil {
			return err
		}
		o.extraSets, o.tools, o.ticksRead = ticks.Sets, ticks.Tools, read
	case recordCircles:
		var circles packet.MagicCircleSets
		if err := json.Unmarshal(r.data, &circles); err != nil {
			return err
		}
		o.circles, o.circlesRead = &circles, read
	case recordFarm:
		rec := farmRecord{At: r.at, saved: true}
		if err := json.Unmarshal(r.data, &rec.Items); err != nil {
			return err
		}
		setIn(&t.farms, id, rec)
		return nil
	default:
		return nil // of a later version
	}
	setIn(&t.clientOptions, id, o)
	return nil
}
