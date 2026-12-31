package app

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// farmRecordsFileName is where versions before items.db had the farms.
const farmRecordsFileName = "farm_records.json"

// farmRecord is a character's farm as last seen on entering it.
type farmRecord struct {
	At    int64             `json:"at"` // unix seconds
	Items []packet.FarmItem `json:"items"`
	saved bool              // read by an earlier run
}

var removeFarmFile = os.Remove // replaced in tests

func farmRecordsPath() string { return DataPath(farmRecordsFileName) }

func parseFarmFile(b []byte) (map[uint64]farmRecord, error) {
	var byKey map[string]farmRecord
	if err := json.Unmarshal(b, &byKey); err != nil {
		return nil, err
	}
	if byKey == nil {
		return nil, errors.New("no records")
	}
	recs := map[uint64]farmRecord{}
	for key, rec := range byKey {
		id, err := strconv.ParseUint(key, 10, 64)
		if err != nil {
			return nil, err
		}
		recs[id] = rec
	}
	return recs, nil
}

// importFarmFile returns the records of the old file and moves them into db,
// nil when there is none. The file goes only once db gave the same back.
func importFarmFile(db *itemStore) map[uint64]farmRecord {
	raw, err := os.ReadFile(farmRecordsPath())
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	var recs map[uint64]farmRecord
	if err == nil {
		recs, err = parseFarmFile(raw)
	}
	if err != nil {
		itemLogger.Printf("farm: %s left as it is: %v", farmRecordsFileName, err)
		return nil
	}
	if db == nil {
		return recs
	}
	if err := moveFarmFile(db, raw, recs); err != nil {
		itemLogger.Printf("farm: %s kept: %v", farmRecordsFileName, err)
		return recs
	}
	itemLogger.Printf("farm: moved %d records into items.db", len(recs))
	return recs
}

func moveFarmFile(db *itemStore, raw []byte, recs map[uint64]farmRecord) error {
	var rows []ownerRecord
	for id, rec := range recs {
		data, err := json.Marshal(rec.Items)
		if err != nil {
			return err
		}
		rows = append(rows, ownerRecord{owner: characterKey(id), kind: recordFarm, at: rec.At, data: data})
	}
	if err := db.importRecords(rows); err != nil {
		return err
	}
	// Compared with the file itself, not with what this version read of it.
	var file map[string]any
	if err := json.Unmarshal(raw, &file); err != nil {
		return err
	}
	for id, rec := range recs {
		got, err := db.readRecord(id, recordFarm)
		if err != nil {
			return err
		}
		if got.at > rec.At {
			continue
		}
		var items any
		if err := json.Unmarshal(got.data, &items); err != nil {
			return err
		}
		if !reflect.DeepEqual(file[characterKey(id)], map[string]any{"at": float64(got.at), "items": items}) {
			return fmt.Errorf("the record of %d is not the same in items.db", id)
		}
	}
	if now, err := os.ReadFile(farmRecordsPath()); err != nil || !bytes.Equal(now, raw) {
		return errors.New("it changed meanwhile")
	}
	return removeFarmFile(farmRecordsPath())
}

// handlePrivateFarm records the facilities of the receiver's own farm. Other
// players' farms and replays are skipped.
func (t *eventPublisher) handlePrivateFarm(p *packet.GamePacket) {
	if t.readOnly.Load() {
		return
	}
	farm, err := packet.ParsePrivateFarm(p.Msg)
	if errors.Is(err, packet.ErrFarmElsewhere) {
		itemLogger.Printf("farm: %v", err)
		return
	}
	if err != nil {
		itemLogger.Printf("farm: %v", err)
		t.noteFarmFailure(p, farm.OwnerId)
		return
	}
	if p.Id == 0 || farm.OwnerId != p.Id {
		itemLogger.Printf("farm: another player's farm, %d facilities not recorded", len(farm.Items))
		return
	}
	itemLogger.Printf("farm: recorded %d facilities", len(farm.Items))
	at := p.At.Unix()
	// Before any snapshot, as when mogugi starts in the middle of a game.
	t.Lock()
	known := t.ownerId == p.Id
	t.Unlock()
	if !known && farm.OwnerName != "" && isOwnCharacterId(p.Id) {
		t.setOwnerCharacter(p.Id, farm.OwnerName)
	}
	t.Lock()
	setIn(&t.farms, p.Id, farmRecord{At: at, Items: farm.Items})
	t.saveRecord(characterKey(p.Id), recordFarm, at, farm.Items)
	if p.Id == t.ownerId {
		t.farmFailed = false
	}
	t.Unlock()
	t.publishOwnerFarm(p.Id, at)
	t.publishOwnerReads(at)
}

// publishOwnerFarm sends the local character's farm record to clients, unless
// id is not the current owner or a replay must not get today's record.
func (t *eventPublisher) publishOwnerFarm(id uint64, at int64) {
	if t.readOnly.Load() {
		return
	}
	t.Lock()
	if id != t.ownerId {
		t.Unlock()
		return
	}
	rec, ok := t.farms[id]
	e := &event.EventOwnerFarm{
		EventBase:  event.EventBase{EventId: event.EventIdOwnerFarm, At: at, Id: characterKey(id)},
		Recorded:   ok,
		Count:      len(rec.Items),
		RecordedAt: rec.At,
		Items:      rec.Items,
	}
	t.ownerFarm = e
	t.Unlock()
	t.publish(e)
}
