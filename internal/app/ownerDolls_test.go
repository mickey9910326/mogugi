package app

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const (
	dollOwner = ownCharacterIdBase + 5
	dollSetA  = 5530175 // one bag with several dolls
	dollB     = 5530137
	dollEid   = uint64(0x10f0) << 40
	dollBagA  = uint64(0x5000)<<40 + 7001
	dollBagB  = uint64(0x5000)<<40 + 7002
)

func withDollBags(t *testing.T, ids ...uint32) {
	t.Helper()
	old := dollBagIds
	t.Cleanup(func() { dollBagIds = old })
	dollBagIds = nil
	if ids != nil {
		dollBagIds = map[uint32]bool{}
	}
	for _, id := range ids {
		dollBagIds[id] = true
	}
}

func dollPublisher(items ...packet.InventoryItem) *eventPublisher {
	p := newTestPublisher()
	p.ownerId = dollOwner
	p.ownerConds = map[uint32]packet.OwnerCondition{}
	p.setOwnerItemsLocked(items)
	return p
}

func lastDolls(t *testing.T, p *eventPublisher) string {
	t.Helper()
	out := "none"
	for _, e := range p.pendingEvents {
		if d, ok := e.(*event.EventOwnerDolls); ok {
			b, err := json.Marshal(d.Dolls)
			if err != nil {
				t.Fatal(err)
			}
			if all, _ := json.Marshal(d); strings.Contains(string(all), fmt.Sprint(dollBagA)) || strings.Contains(string(all), fmt.Sprint(dollEid+1)) {
				t.Errorf("an EID left the backend: %s", all)
			}
			out = strings.ReplaceAll(string(b), `"`, "")
		}
	}
	return out
}

func dollSummon(owner, doll uint64, kind byte, bag uint64) *packet.GamePacket {
	msg := []packet.IMessageElem{packet.NewMessageElemLong(doll), packet.NewMessageElemByte(kind)}
	if bag != 0 {
		msg = append(msg, packet.NewMessageElemLong(bag))
	}
	return opPacket(packet.OpcodeSummonAppear, owner, msg...)
}

func dollRecall(owner, doll uint64) *packet.GamePacket {
	return opPacket(packet.OpcodeSummonDisappear, owner, packet.NewMessageElemLong(doll))
}

func TestOwnerDolls_Summoned(t *testing.T) {
	withDollBags(t, dollSetA, dollB)
	p := dollPublisher(
		packet.InventoryItem{EID: dollBagA, ItemID: dollSetA, Pocket: 2},
		packet.InventoryItem{EID: dollBagB, ItemID: dollB, Pocket: 114}, // inside another bag
		packet.InventoryItem{EID: 1, ItemID: 2000, Pocket: 2},
	)
	step := func(when, want string, pks ...*packet.GamePacket) {
		t.Helper()
		for _, pk := range pks {
			p.handlePacket(pk)
		}
		p.settleOwnerDolls(time.Now().Add(time.Minute))
		if got := lastDolls(t, p); got != want {
			t.Errorf("%s: %s, want %s", when, got, want)
		}
	}
	p.publishOwnerDolls(1)
	const owned = `{owned:[5530137,5530175],active:`
	step("none", owned+`[]}`)
	step("a set", owned+`[5530175]}`,
		dollSummon(dollOwner, dollEid+1, 6, dollBagA), dollSummon(dollOwner, dollEid+2, 6, dollBagA))
	step("a second bag", owned+`[5530137,5530175]}`, dollSummon(dollOwner, dollEid+3, 6, dollBagB))
	step("others' summons", owned+`[5530137,5530175]}`,
		dollSummon(dollOwner+1, dollEid+4, 6, dollBagA), dollSummon(dollOwner, dollEid+5, 11, 0), dollRecall(dollOwner+1, dollEid+3))
	step("one of the set gone", owned+`[5530137,5530175]}`, dollRecall(dollOwner, dollEid+1))
	step("the set gone", owned+`[5530137]}`, dollRecall(dollOwner, dollEid+2))
	step("all gone", owned+`[]}`, dollRecall(dollOwner, dollEid+3))
}

func TestOwnerDolls_UnknownBag(t *testing.T) {
	withDollBags(t, dollSetA)
	p := dollPublisher(packet.InventoryItem{EID: dollBagA, ItemID: dollSetA, Pocket: 2})
	p.ownerConds[dollCondition] = packet.OwnerCondition{Id: dollCondition}
	p.publishOwnerDolls(1)
	if got := lastDolls(t, p); got != `{owned:[5530175],active:null}` {
		t.Errorf("summoned before: %s", got)
	}
	delete(p.ownerConds, dollCondition)
	p.handlePacket(dollSummon(dollOwner, dollEid+1, 6, 12345))
	p.settleOwnerDolls(time.Now().Add(time.Minute))
	if got := lastDolls(t, p); got != `{owned:[5530175],active:null}` {
		t.Errorf("a bag that is not in the inventory: %s", got)
	}
	p.dolls = nil
	p.ownerConds = nil
	p.publishOwnerDolls(1)
	if got := lastDolls(t, p); got != `{owned:[5530175],active:null}` {
		t.Errorf("unread conditions: %s", got)
	}
}

// The recall of the last doll comes before the end of the condition.
func TestOwnerDolls_WaitsForTheCondition(t *testing.T) {
	withDollBags(t, dollSetA)
	p := dollPublisher(packet.InventoryItem{EID: dollBagA, ItemID: dollSetA, Pocket: 2})
	p.condAfter = func(time.Duration, func()) func() bool { return func() bool { return true } }
	at := time.Unix(1000, 0)
	send := func(pk *packet.GamePacket) { pk.At = at; p.handlePacket(pk) }
	send(dollSummon(dollOwner, dollEid+1, 6, dollBagA))
	send(condAdd(dollOwner, dollCondition, 0, "CDR:f:2;"))
	p.settleOwnerDolls(at.Add(time.Minute))
	send(dollRecall(dollOwner, dollEid+1))
	send(condRemove(dollOwner, dollCondition))
	p.settleOwnerDolls(at.Add(time.Minute))
	for _, e := range p.pendingEvents {
		if d, ok := e.(*event.EventOwnerDolls); ok && d.Dolls.Active == nil {
			t.Error("showed an unknown bag in between")
		}
	}
	if got := lastDolls(t, p); got != `{owned:[5530175],active:[]}` {
		t.Errorf("after the recall: %s", got)
	}
}

// Bags that are moved are only read again with the next summon or snapshot, but
// one that left with its dolls out must not stay summoned.
func TestOwnerDolls_MovedBags(t *testing.T) {
	withDollBags(t, dollSetA, dollB)
	start := func() *eventPublisher {
		p := dollPublisher(
			packet.InventoryItem{EID: dollBagA, ItemID: dollSetA, Pocket: 2},
			packet.InventoryItem{EID: dollBagB, ItemID: dollB, Pocket: 2},
		)
		p.publishOwnerDolls(1)
		p.handlePacket(dollSummon(dollOwner, dollEid+1, 6, dollBagA))
		p.settleOwnerDolls(time.Now().Add(time.Minute))
		return p
	}
	check := func(when string, p *eventPublisher, want string) {
		t.Helper()
		p.settleOwnerDolls(time.Now().Add(time.Minute))
		if got := lastDolls(t, p); got != want {
			t.Errorf("%s: %s, want %s", when, got, want)
		}
	}
	const out = `{owned:[5530137,5530175],active:[5530175]}`
	p := start()
	p.handlePacket(removePacket(time.Now(), dollBagB, 2))
	check("another bag left", p, out)
	p = start()
	p.handlePacket(removePacket(time.Now(), dollBagA, 2))
	p.handlePacket(recordPacket(time.Now(), dollBagA, dollSetA, 114))
	check("moved into another bag", p, out)
	p = start()
	p.handlePacket(removePacket(time.Now(), dollBagA, 2))
	check("left while its dolls are out", p, `{owned:[5530137],active:null}`)
}

func TestOwnerDolls_SnapshotAndReset(t *testing.T) {
	withTestItemDB(t)
	withDollBags(t, dollSetA)
	p := newTestPublisher()
	p.ctx = t.Context()
	p.publishOwnerDolls(1)
	if got := lastDolls(t, p); got != "none" {
		t.Errorf("before a snapshot: %s", got)
	}
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if got := lastDolls(t, p); got != `{owned:[],active:[]}` {
		t.Errorf("snapshot: %s", got)
	}
	// A channel change recalls them, and no packet tells so.
	p.dolls = map[uint64]uint64{dollEid + 1: dollBagA}
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if len(p.dolls) != 0 {
		t.Error("the dolls survived a channel change")
	}
	read := func() string {
		b, _ := json.Marshal(p.ownerReadsLocked(1).Dolls)
		return string(b)
	}
	if got := read(); strings.Contains(got, "failed") || got == "null" {
		t.Errorf("read state: %s", got)
	}
	dollBagIds = nil // the game data has no such table
	if got := read(); !strings.Contains(got, `"failed":true`) {
		t.Errorf("read state without the table: %s", got)
	}
	if p.ownerDollsLocked(1).Dolls != nil {
		t.Error("a list without the table")
	}
	withDollBags(t, dollSetA)
	p.dolls = map[uint64]uint64{dollEid + 1: dollBagA}
	p.switchReader(nil, "live", true)
	if p.dolls != nil || p.ownerDollsLocked(1).Dolls != nil {
		t.Error("the dolls survived a reset")
	}
}

func TestReadDollBags(t *testing.T) {
	dir := t.TempDir()
	if ids := readDollBags(dir); ids != nil {
		t.Errorf("no file: %v", ids)
	}
	path := filepath.Join(dir, gameDataDbFile)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("CREATE TABLE item (Id)"); err != nil {
		t.Fatal(err)
	}
	if ids := readDollBags(dir); ids != nil {
		t.Errorf("older data: %v", ids)
	}
	if _, err := db.Exec("CREATE TABLE gd_doll_bag (item_id); INSERT INTO gd_doll_bag VALUES (2083), (5530175)"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if ids := readDollBags(dir); len(ids) != 2 || !ids[2083] {
		t.Errorf("ids = %v", ids)
	}
	// An update replaces the file while mogugi runs.
	if err := os.Rename(path, path+".old"); err != nil {
		t.Errorf("the file is still open: %v", err)
	}
}

// A recording: a bag of several dolls is summoned and recalled two seconds later.
func TestOwnerDollsFixture(t *testing.T) {
	withTestItemDB(t)
	withDollBags(t, dollSetA)
	var got []string
	for _, e := range replayFixture(t, "packet_capture_20261031_052725.pcapng") {
		if d, ok := e.(*event.EventOwnerDolls); ok {
			b, _ := json.Marshal(d.Dolls)
			got = append(got, string(b))
		}
	}
	want := `{"owned":[5530175],"active":[]} {"owned":[5530175],"active":[5530175]} {"owned":[5530175],"active":[]}`
	if s := strings.Join(got, " "); s != want {
		t.Errorf("got %s, want %s", s, want)
	}
}
