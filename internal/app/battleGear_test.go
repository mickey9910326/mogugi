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
	if err := p.dgnLog.Open(code, "1", "測試角色", time.Unix(100, 0), 717000, "", "", p.battleGear(100), seed); err != nil {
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

func TestBattleGear_OnePerRunFromTheEntry(t *testing.T) {
	plainLogs(t)
	for _, code := range []string{"brileith", "crombas"} {
		path, p := gearRun(t, code, nil, []event.IEvent{hitOn("b1", 120)}, []event.IEvent{hitOn("c", 400)})
		p.dgnLog.Close()
		if g := gearLines(t, path); len(g) != 1 || g[0].At != 100 || g[0].Name != "測試角色" || len(g[0].Events) == 0 {
			t.Fatalf("%s: gear = %+v, want one of the entry", code, g)
		}
		if recs, err := scanBattleRecords(dungeonLogDirPath); err != nil || len(recs) != 1 || recs[0].GearAt != 100 {
			t.Errorf("%s: records = %+v, %v", code, recs, err)
		}
	}
}

func TestBattleGear_FollowsTheMetaLine(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "brileith", nil)
	p.dgnLog.Close()
	b, _ := os.ReadFile(path)
	if lines := strings.Split(string(b), "\n"); !strings.HasPrefix(lines[0], `{"Kind":"meta"`) || !strings.HasPrefix(lines[1], gearLinePrefix) {
		t.Errorf("first lines = %.80s / %.80s", lines[0], lines[1])
	}
}

func TestBattleGear_KeepsWhatWasWornOnEntry(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "brileith", nil, []event.IEvent{hitOn("b1", 120)})
	p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 2, ItemID: 40002, Pocket: 10}})
	p.pendingEvents = []event.IEvent{hitOn("c", 400)}
	p.flushNow()
	p.dgnLog.Close()
	b, _ := json.Marshal(gearLines(t, path))
	if !strings.Contains(string(b), "40001") || strings.Contains(string(b), "40002") {
		t.Errorf("gear = %s, want item 40001 only", b)
	}
}

func TestBattleGear_NotAddedAfterTheEntry(t *testing.T) {
	plainLogs(t)
	path, p := gearRun(t, "brileith", func(p *eventPublisher) { p.ownerProfile = nil }, []event.IEvent{hitOn("b1", 120)})
	p.ownerProfile = &packet.OwnerProfile{}
	p.pendingEvents = []event.IEvent{hitOn("b1", 121)}
	p.flushNow()
	p.dgnLog.Close()
	if g := gearLines(t, path); len(g) != 0 {
		t.Errorf("gear = %+v, want none: it is not what was worn on entry", g)
	}
}

func TestBattleGear_NothingWithoutTheCharacter(t *testing.T) {
	plainLogs(t)
	_, p := gearRun(t, "brileith", func(p *eventPublisher) { p.ownerProfile = nil }, []event.IEvent{hitOn("b1", 120)})
	p.dgnLog.Close()
	if recs, _ := scanBattleRecords(dungeonLogDirPath); len(recs) != 1 || len(recs[0].Fights) != 1 || recs[0].GearAt != 0 {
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
	if len(recs) != 1 || len(recs[0].Fights) != 1 || recs[0].GearAt != 100 {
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
		if w := get(path, 100); w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &g) != nil || g.At != 100 || len(g.Events) == 0 {
			t.Errorf("gz=%v: %d %s", gz, w.Code, w.Body)
		}
		if w := get(path, 10); w.Code != 404 {
			t.Errorf("gz=%v: no such gear gave %d", gz, w.Code)
		}
		if w := get("x.ndjson", 400); w.Code != 404 {
			t.Errorf("gz=%v: no such file gave %d", gz, w.Code)
		}
	}
}

func TestDungeonOpenStoresTheCharacter(t *testing.T) {
	plainLogs(t)
	dungeonLogDirPath = t.TempDir()
	p := newTestPublisher()
	const id = ownCharacterIdBase + 7
	p.ownerProfile = &packet.OwnerProfile{}
	p.handleQuestInfo(questInfoPacket(7, 717000, "布里萊赫"))
	p.handleSetLocation(setLocationPacket(id, 35001))
	name := p.dgnLog.fd.Name()
	p.dgnLog.Close()
	var meta dungeonLogMeta
	if err := json.Unmarshal(firstLine(t, dungeonLogDirPath), &meta); err != nil {
		t.Fatal(err)
	}
	if meta.PlayerId != strconv.FormatUint(id, 10) || len(gearLines(t, name)) != 1 {
		t.Errorf("meta = %+v, gear lines = %d", meta, len(gearLines(t, name)))
	}
}
