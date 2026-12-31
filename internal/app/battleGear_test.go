package app

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// readGear is battleGear as a reader sees it.
type readGear struct {
	At     int64
	Name   string
	Events []map[string]any
}

func bossAppear(id string, race uint32) event.IEvent {
	return &event.EventEntityAppear{EventBase: event.EventBase{EventId: event.EventIdEntityAppear, Id: id}, RaceId: race, Name: id}
}

func hitOn(target string, at int64) event.IEvent {
	return &event.EventDamage{EventBase: event.EventBase{EventId: event.EventIdDamage, Id: "1", At: at}, TargetId: target, Damage: 10}
}

// gearRun plays batches through a publisher that has read its character.
func gearRun(t *testing.T, code string, setup func(p *eventPublisher), batches ...[]event.IEvent) (string, *eventPublisher) {
	t.Helper()
	dungeonLogDirPath = t.TempDir()
	p := newTestPublisher()
	p.ownerName = "測試角色"
	p.ownerProfile = &packet.OwnerProfile{}
	p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 1, ItemID: 40001, Pocket: 10}})
	if setup != nil {
		setup(p)
	}
	seed := []event.IEvent{bossAppear("b1", 7600), bossAppear("b1x", 7600), bossAppear("b2", 7601), bossAppear("c", 7602), bossAppear("add", 99)}
	if err := p.dgnLog.Open(code, "MRD_1S", "測試角色", time.Unix(100, 0), 717000, "", "", seed); err != nil {
		t.Fatal(err)
	}
	for _, b := range batches {
		p.pendingEvents = b
		p.flushNow()
	}
	files, _ := filepath.Glob(filepath.Join(dungeonLogDirPath, "*.ndjson"))
	if len(files) != 1 {
		t.Fatalf("got %d files", len(files))
	}
	return files[0], p
}

func gearLines(t *testing.T, path string) []readGear {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var out []readGear
	for _, line := range strings.Split(string(b), "\n") {
		if strings.HasPrefix(line, gearLinePrefix) {
			var g readGear
			if err := json.Unmarshal([]byte(line), &g); err != nil {
				t.Fatal(err)
			}
			out = append(out, g)
		}
	}
	return out
}

func plainLogs(t *testing.T) {
	old := dungeonGzipEnabled
	dungeonGzipEnabled = false
	t.Cleanup(func() { dungeonGzipEnabled = old })
}

func TestBattleGear_OncePerBoss(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "brileith", nil,
		[]event.IEvent{hitOn("add", 110)},
		[]event.IEvent{hitOn("b1", 120), hitOn("b1", 121)},
		[]event.IEvent{hitOn("b1x", 200)}, // a second try
		[]event.IEvent{hitOn("b2", 260), hitOn("b1x", 261)},
		[]event.IEvent{hitOn("c", 400)},
	)
	p.dgnLog.Close()
	var ats []int64
	for _, g := range gearLines(t, path) {
		ats = append(ats, g.At)
		if g.Name != "測試角色" || len(g.Events) == 0 {
			t.Errorf("gear = %+v", g)
		}
	}
	if len(ats) != 4 || ats[0] != 120 || ats[1] != 200 || ats[2] != 260 || ats[3] != 400 {
		t.Fatalf("gear at %v, want 120 200 260 400", ats)
	}
	recs, err := scanBattleRecords(dungeonLogDirPath)
	if err != nil || len(recs) != 1 || len(recs[0].Fights) != 2 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
	if a, b := recs[0].Fights[0].GearAt, recs[0].Fights[1].GearAt; a != 200 || b != 400 {
		t.Errorf("gearAt = %d and %d, want the start of each fight, 200 and 400", a, b)
	}
}

func TestBattleGear_RewardsOnlyRunTakesOne(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "crombas", nil, []event.IEvent{hitOn("add", 110)}, []event.IEvent{hitOn("b1", 120)})
	p.dgnLog.Close()
	if g := gearLines(t, path); len(g) != 1 || g[0].At != 110 {
		t.Fatalf("gear = %+v, want one at the first hit", g)
	}
	recs, _ := scanBattleRecords(dungeonLogDirPath)
	if len(recs) != 1 || len(recs[0].Fights) != 0 || recs[0].GearAt != 110 {
		t.Errorf("records = %+v", recs)
	}
}

func TestBattleGear_NothingWithoutTheCharacter(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "brileith", func(p *eventPublisher) { p.ownerProfile = nil }, []event.IEvent{hitOn("b1", 120)})
	p.dgnLog.Close()
	if g := gearLines(t, path); len(g) != 0 {
		t.Errorf("gear = %+v, want none", g)
	}
	recs, _ := scanBattleRecords(dungeonLogDirPath)
	if len(recs) != 1 || len(recs[0].Fights) != 1 || recs[0].Fights[0].GearAt != 0 {
		t.Errorf("records = %+v", recs)
	}
}

func TestBattleGear_LeavesTheSnapshotOfClientsAlone(t *testing.T) {
	plainLogs(t)
	_, p := gearRun(t, "brileith", func(p *eventPublisher) { p.ownerConds = map[uint32]packet.OwnerCondition{}; p.condForce = false },
		[]event.IEvent{hitOn("b1", 120)})
	defer p.dgnLog.Close()
	if p.condForce {
		t.Error("recording must not force the next condition event out")
	}
}

// A record cut off by a crash gets its summary later, from the lines alone.
func TestBattleGear_Backfill(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "brileith", nil, []event.IEvent{hitOn("b1", 120)}, []event.IEvent{hitOn("b1", 150)})
	p.dgnLog.Close()
	b, _ := os.ReadFile(path)
	lines := strings.Split(strings.TrimSpace(string(b)), "\n")
	if err := os.WriteFile(path, []byte(strings.Join(lines[:len(lines)-1], "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	backfillSummaries(dungeonLogDirPath)
	recs, _ := scanBattleRecords(dungeonLogDirPath)
	if len(recs) != 1 || len(recs[0].Fights) != 1 || recs[0].Fights[0].GearAt != 120 {
		t.Errorf("records = %+v", recs)
	}
}

func TestHandlerBattleGear(t *testing.T) {
	for _, gz := range []bool{false, true} {
		old := dungeonGzipEnabled
		dungeonGzipEnabled = gz
		t.Cleanup(func() { dungeonGzipEnabled = old })
		path, p := gearRun(t, "brileith", nil, []event.IEvent{hitOn("b1", 120)}, []event.IEvent{hitOn("c", 400)})
		p.dgnLog.Close()
		p.dgnLog.waitCompress()
		get := func(file string, at int64) *httptest.ResponseRecorder {
			w := httptest.NewRecorder()
			httpHandlerBattleGear(w, httptest.NewRequest("GET", "/api/battles/gear?file="+filepath.Base(file)+"&at="+strconv.FormatInt(at, 10), nil))
			return w
		}
		var g readGear
		if w := get(path, 400); w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &g) != nil || g.At != 400 || len(g.Events) == 0 {
			t.Errorf("gz=%v: %d %s", gz, w.Code, w.Body)
		}
		if w := get(path, 401); w.Code != 404 {
			t.Errorf("gz=%v: no such gear gave %d", gz, w.Code)
		}
		if w := get("x.ndjson", 400); w.Code != 404 {
			t.Errorf("gz=%v: no such file gave %d", gz, w.Code)
		}
	}
}
