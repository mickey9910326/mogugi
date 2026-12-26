package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const savedA, savedB = ownCharacterIdBase + 5, ownCharacterIdBase + 6

// restart is a new process with the same items.db and data directory.
func restart(t *testing.T) *eventPublisher {
	t.Helper()
	if itemDB != nil {
		itemDB.flush()
	}
	p := newTestPublisher()
	p.ctx = t.Context()
	p.loadSavedRecords()
	return p
}

func enterAs(p *eventPublisher, id uint64, items ...packet.InventoryItem) {
	p.setOwnerCharacter(id, fmt.Sprint(id))
	p.Lock()
	p.setOwnerItemsLocked(items)
	p.noteTickToolsLocked()
	p.snapshot.at = 1
	p.Unlock()
}

// savedText is the read states with what the owner has: ticks of the first set,
// ability of the first circle, farm items and pets.
func savedText(t *testing.T, p *eventPublisher) string {
	t.Helper()
	p.Lock()
	defer p.Unlock()
	r := p.ownerReadsLocked(1)
	b, err := json.Marshal([]*event.ReadState{r.Ticks, r.Circles, r.Farm, r.Pets})
	if err != nil {
		t.Fatal(err)
	}
	ticks, circle, pets := "-", "-", "-"
	if e := p.extraSetsEventLocked(1); len(e.Sets) > 0 && e.Sets[0].Swap != nil {
		ticks = fmt.Sprint(*e.Sets[0].Swap)
	}
	if c := p.ownerMagicCirclesLocked(); c != nil && c.Sets[0][0] != nil {
		circle = fmt.Sprint(c.Sets[0][0].Ability)
	}
	if e := p.ownerPetsLocked(1); e.Pets != nil {
		pets = fmt.Sprint(len(e.Pets))
	}
	return strings.ReplaceAll(string(b), `"`, "") + " " + strings.Join([]string{ticks, circle, fmt.Sprint(len(p.farms[p.ownerId].Items)), pets}, " ")
}

func checkSaved(t *testing.T, p *eventPublisher, when, want string) {
	t.Helper()
	if got := savedText(t, p); got != want {
		t.Errorf("%s:\n got %s\nwant %s", when, got, want)
	}
}

func optionsOf(id uint64, at int64, lock int) *packet.GamePacket {
	return clientOptionPacket(id, at, fmt.Sprintf(`<mcsetlist id0="11|0|0"/><aess><aesTab index="0" lock="%d" echo="1"/></aess>`, lock))
}

var savedGear = []packet.InventoryItem{magicItem(0x11, 274), extraSwitchItem(900, 2000)}

func TestSavedRecords_Restart(t *testing.T) {
	db := withTestItemDB(t)
	withFarmDataDir(t)
	p := restart(t)
	p.handlePacket(loginPacket("one", []uint64{savedA, savedA + 100}, petEid))
	p.handlePacket(petPacket(petEid, 10))
	enterAs(p, savedA, savedGear...)
	p.handleClientOption(optionsOf(savedA, 50, 96))
	p.handlePrivateFarm(farmPacket(savedA, savedA, 60, 57, 58))
	checkSaved(t, p, "this run", "[{at:50},{at:50},{at:60},{at:100}] 96 274 2 1")

	q := restart(t)
	checkSaved(t, q, "no character yet", "[null,null,null,null] - - 0 -")
	enterAs(q, savedA, savedGear...)
	const old = "[{at:50,saved:true},{at:50,saved:true},{at:60,saved:true},{at:100,saved:true}] 96 274 2 1"
	checkSaved(t, q, "restarted", old)
	enterAs(q, savedA+100, savedGear...)
	checkSaved(t, q, "same account", "[null,null,null,{at:100,saved:true}] - - 0 1")
	enterAs(q, savedB, savedGear...)
	checkSaved(t, q, "a character of no known account", "[null,null,null,null] - - 0 -")
	enterAs(q, savedA, savedGear...)
	checkSaved(t, q, "back", old)

	// Another account has its own list, and never the one of the first.
	q.handlePacket(loginPacket("two", []uint64{savedB}, petEid+1, petEid+2))
	enterAs(q, savedB, savedGear...)
	checkSaved(t, q, "another account, pets on their way", "[null,null,null,null] - - 0 -")
	q.handlePacket(petPacket(petEid+1, 11))
	q.handlePacket(petPacket(petEid+2, 12))
	checkSaved(t, q, "another account", "[null,null,null,{at:100}] - - 0 2")

	// New ones replace the old ones, one by one.
	enterAs(q, savedA, savedGear...)
	q.handleClientOption(optionsOf(savedA, 70, 7))
	checkSaved(t, q, "new settings", "[{at:70},{at:70},{at:60,saved:true},{at:100,saved:true}] 7 274 2 1")
	q.handlePrivateFarm(farmPacket(savedA, savedA, 80))
	q.handlePacket(loginPacket("one", []uint64{savedA}))
	r := restart(t)
	enterAs(r, savedA, savedGear...)
	checkSaved(t, r, "replaced", "[{at:70,saved:true},{at:70,saved:true},{at:80,saved:true},{at:100,saved:true}] 7 274 0 0")
	enterAs(r, savedA+100, savedGear...)
	checkSaved(t, r, "no longer in the account", "[null,null,null,null] - - 0 -")

	rows, err := db.db.Query(`SELECT owner || kind || data FROM owner_records UNION ALL SELECT character_id || account FROM account_characters`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		for _, secret := range []string{"SecretName", fmt.Sprint(petEid), "one", "two"} {
			if strings.Contains(s, secret) {
				t.Errorf("%q is in the database: %s", secret, s)
			}
		}
	}
}

// The game numbers the sets by their switch items, so other ones are other sets.
func TestSavedRecords_TicksOfOtherSets(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := restart(t)
	p.handleClientOption(optionsOf(savedA, 50, 96)) // saved with the snapshot after it
	enterAs(p, savedA, savedGear...)
	bad := optionsOf(savedA, 60, 1)
	bad.Msg = bad.Msg[:1]

	const circles = "{at:50,saved:true},null,null]"
	for name, c := range map[string]struct {
		items  []packet.InventoryItem
		want   string
		failed string
	}{
		"the same": {savedGear, "[{at:50,saved:true}," + circles + " 96 274 0 -", "[{at:50,failed:true,saved:true},{at:50,failed:true,saved:true},null,null] 96 274 0 -"},
		"another":  {[]packet.InventoryItem{savedGear[0], extraSwitchItem(901, 2000)}, "[null," + circles + " - 274 0 -", "[{at:0,failed:true},{at:50,failed:true,saved:true},null,null] - 274 0 -"},
		"one more": {append([]packet.InventoryItem{extraSwitchItem(901, 2009)}, savedGear...), "[null," + circles + " - 274 0 -", "[{at:0,failed:true},{at:50,failed:true,saved:true},null,null] - 274 0 -"},
	} {
		q := restart(t)
		enterAs(q, savedA, c.items...)
		checkSaved(t, q, name, c.want)
		q.handleClientOption(bad)
		checkSaved(t, q, name+", then unreadable", c.failed)
	}
}

func TestSavedRecords_UnreadablePets(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := restart(t)
	p.handlePacket(loginPacket("one", []uint64{savedA}, petEid))
	p.handlePacket(petPacket(petEid, 10))
	cut := func(account string, n int) *packet.GamePacket {
		l := loginPacket(account, []uint64{savedA}, petEid)
		l.Msg = l.Msg[:n]
		return l
	}
	for name, c := range map[string]struct {
		login *packet.GamePacket
		want  string
	}{
		"same account":    {cut("one", 8), "[null,null,null,{at:100,failed:true,saved:true}] - - 0 1"},
		"account unread":  {cut("one", 1), "[null,null,null,{at:100,failed:true,saved:true}] - - 0 1"},
		"another account": {cut("two", 8), "[null,null,null,{at:100,saved:true}] - - 0 1"},
	} {
		q := restart(t)
		q.handlePacket(c.login)
		enterAs(q, savedA)
		checkSaved(t, q, name, c.want)
		enterAs(q, savedB)
		checkSaved(t, q, name+", a character of no known account", "[null,null,null,{at:0,failed:true}] - - 0 -")
	}
}

func TestSavedRecords_Replay(t *testing.T) {
	db := withTestItemDB(t)
	withFarmDataDir(t)
	p := restart(t)
	p.handlePacket(loginPacket("one", []uint64{savedA}, petEid))
	p.handlePacket(petPacket(petEid, 10))
	enterAs(p, savedA, savedGear...)
	p.handleClientOption(optionsOf(savedA, 50, 96))
	p.handlePrivateFarm(farmPacket(savedA, savedA, 60, 57))

	q := restart(t)
	q.SetReadOnly(true)
	q.switchReader(nil, "replay", true)
	enterAs(q, savedA, savedGear...)
	checkSaved(t, q, "a replay reads none", "[null,null,null,null] - - 0 -")
	q.handlePacket(loginPacket("two", []uint64{savedA}))
	q.handleClientOption(optionsOf(savedA, 10, 1))
	q.handlePrivateFarm(farmPacket(savedA, savedA, 90, 1, 2, 3))
	checkSaved(t, q, "its own", "[{at:10},{at:10},null,{at:100}] 1 274 0 0")
	q.switchReader(nil, "live", true)
	q.SetReadOnly(false)
	enterAs(q, savedA, savedGear...)
	const old = "[{at:50,saved:true},{at:50,saved:true},{at:60,saved:true},{at:100,saved:true}] 96 274 1 1"
	checkSaved(t, q, "live again", old)
	r := restart(t)
	enterAs(r, savedA, savedGear...)
	checkSaved(t, r, "a replay writes none", old)
	var n int
	if err := db.db.QueryRow(`SELECT COUNT(*) FROM owner_records`).Scan(&n); err != nil || n != 4 {
		t.Errorf("%d records, %v, want 4", n, err)
	}
}

// The clients drop the pets with a replay, also when the character stays.
func TestSavedRecords_PetsSentAgainAfterAReplay(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := restart(t)
	p.handlePacket(loginPacket("one", []uint64{giantOwnerId}, petEid))
	p.handlePacket(petPacket(petEid, 10))
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	p.switchReader(nil, "replay", true)
	p.switchReader(nil, "live", true)
	p.pendingEvents = nil
	p.handleChannelCharacterInfo(giantSnapshotPacket(t))
	if got := lastPets(t, p); got != "[10] true" {
		t.Errorf("got %s", got)
	}
}

func TestSavedRecords_WithoutDatabase(t *testing.T) {
	withFarmDataDir(t)
	orig := itemDB
	itemDB = nil
	t.Cleanup(func() { itemDB = orig })
	raw := writeFarmFile(t, map[uint64]int64{savedA: 40, savedB: 41})
	p := restart(t)
	enterAs(p, savedA, savedGear...)
	checkSaved(t, p, "the file still counts", "[null,null,{at:40,saved:true},null] - - 1 -")
	p.handlePacket(loginPacket("one", []uint64{savedA}, petEid))
	p.handlePacket(petPacket(petEid, 10))
	p.handleClientOption(optionsOf(savedA, 50, 96))
	p.handlePrivateFarm(farmPacket(savedA, savedA, 60, 57, 58))
	checkSaved(t, p, "in memory", "[{at:50},{at:50},{at:60},{at:100}] 96 274 2 1")
	enterAs(p, savedB)
	enterAs(p, savedA, savedGear...)
	checkSaved(t, p, "back", "[{at:50},{at:50},{at:60},{at:100}] 96 274 2 1")
	if got, err := os.ReadFile(farmRecordsPath()); err != nil || string(got) != raw {
		t.Errorf("the file changed: %v", err)
	}
}

func TestSavedRecords_UnreadableRow(t *testing.T) {
	db := withTestItemDB(t)
	withFarmDataDir(t)
	for _, kind := range []string{recordTicks, recordCircles, recordFarm, recordPets, "later version"} {
		if err := db.saveRecord(fmt.Sprint(savedA), kind, 5, []byte("{oops")); err != nil {
			t.Fatal(err)
		}
	}
	p := restart(t)
	enterAs(p, savedA, savedGear...)
	checkSaved(t, p, "unreadable rows", "[null,null,null,null] - - 0 -")
}

// writeFarmFile makes a farm_records.json of one facility each, and returns it.
func writeFarmFile(t *testing.T, at map[uint64]int64) string {
	t.Helper()
	recs := map[string]farmRecord{}
	for id, a := range at {
		recs[fmt.Sprint(id)] = farmRecord{At: a, Items: []packet.FarmItem{{FacilityId: 57, Metadata: "EST:1:5;"}}}
	}
	b, err := json.MarshalIndent(recs, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(farmRecordsPath(), b, 0o644); err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func farmTimes(p *eventPublisher) map[uint64]int64 {
	out := map[uint64]int64{}
	for id, rec := range p.farms {
		out[id] = rec.At
	}
	return out
}

func farmFileExists() bool {
	_, err := os.Stat(farmRecordsPath())
	return !errors.Is(err, os.ErrNotExist)
}

func TestFarmImport(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	want := map[uint64]int64{savedA: 40, savedB: 41}
	writeFarmFile(t, want)
	for _, when := range []string{"first start", "second start"} {
		if got := farmTimes(restart(t)); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %v, want %v", when, got, want)
		}
		if files, _ := filepath.Glob(DataPath("farm_records*")); len(files) != 0 {
			t.Errorf("%s: left %v", when, files)
		}
	}
	p := restart(t)
	if it := p.farms[savedA].Items; len(it) != 1 || it[0] != (packet.FarmItem{FacilityId: 57, Metadata: "EST:1:5;"}) {
		t.Errorf("items %+v", it)
	}
	// The file of an older mogugi used in between: only its newer records count.
	p.handlePrivateFarm(farmPacket(savedA, savedA, 60, 57, 58))
	p = restart(t)
	writeFarmFile(t, map[uint64]int64{savedA: 59, savedB: 61})
	if got := farmTimes(restart(t)); !reflect.DeepEqual(got, map[uint64]int64{savedA: 60, savedB: 61}) || farmFileExists() {
		t.Errorf("an older file won: %v, file left %v", got, farmFileExists())
	}
}

func TestFarmImport_KeepsTheFile(t *testing.T) {
	remove := func(t *testing.T, f func(string) error) {
		orig := removeFarmFile
		removeFarmFile = f
		t.Cleanup(func() { removeFarmFile = orig })
	}
	t.Run("cannot be removed", func(t *testing.T) {
		withTestItemDB(t)
		withFarmDataDir(t)
		writeFarmFile(t, map[uint64]int64{savedA: 40})
		orig := removeFarmFile
		remove(t, func(string) error { return errors.New("in use") })
		p := restart(t)
		p.handlePrivateFarm(farmPacket(savedA, savedA, 60, 57, 58))
		if got := farmTimes(restart(t)); got[savedA] != 60 || !farmFileExists() {
			t.Errorf("times %v, file left %v", got, farmFileExists())
		}
		removeFarmFile = orig
		if got := farmTimes(restart(t)); got[savedA] != 60 || farmFileExists() {
			t.Errorf("next start: times %v, file left %v", got, farmFileExists())
		}
	})
	for name, text := range map[string]string{"cut short": `{"1": {"at": 5`, "null": "null", "no id": `{"x": {"at": 5, "items": []}}`} {
		t.Run(name, func(t *testing.T) {
			withTestItemDB(t)
			withFarmDataDir(t)
			if err := os.WriteFile(farmRecordsPath(), []byte(text), 0o644); err != nil {
				t.Fatal(err)
			}
			p := restart(t)
			p.handlePrivateFarm(farmPacket(savedA, savedA, 60, 57))
			if got := farmTimes(restart(t)); !reflect.DeepEqual(got, map[uint64]int64{savedA: 60}) {
				t.Errorf("times %v", got)
			}
			if b, err := os.ReadFile(farmRecordsPath()); err != nil || string(b) != text {
				t.Errorf("the file is %q, %v", b, err)
			}
		})
	}
	// What the database cannot give back must stay in the file.
	t.Run("more than this version knows", func(t *testing.T) {
		withTestItemDB(t)
		withFarmDataDir(t)
		text := fmt.Sprintf(`{"%d": {"at": 5, "items": [{"facilityId": 57, "metadata": "", "later": 1}]}}`, savedA)
		if err := os.WriteFile(farmRecordsPath(), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := farmTimes(restart(t)); got[savedA] != 5 || !farmFileExists() {
			t.Errorf("times %v, file left %v", got, farmFileExists())
		}
	})
	t.Run("import fails", func(t *testing.T) {
		db := withTestItemDB(t)
		withFarmDataDir(t)
		writeFarmFile(t, map[uint64]int64{savedA: 40})
		if _, err := db.db.Exec(`CREATE TRIGGER no BEFORE INSERT ON owner_records BEGIN SELECT RAISE(ABORT, 'full'); END`); err != nil {
			t.Fatal(err)
		}
		if got := farmTimes(restart(t)); got[savedA] != 40 || !farmFileExists() {
			t.Errorf("times %v, file left %v", got, farmFileExists())
		}
	})
}
