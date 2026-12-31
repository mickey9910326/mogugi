package app

import (
	"bufio"
	"bytes"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
)

// battleGear is a line of a run file: what a gear code is made of, as the local
// character was when a boss was first hit. The UI makes the code from it.
type battleGear struct {
	Kind   string `json:"Kind"` // always "gear"
	At     int64  `json:"At"`
	Name   string `json:"Name"`
	Events any    `json:"Events"`
}

// gearLinePrefix tells the line from the others without parsing it.
const gearLinePrefix = `{"Kind":"gear","At":`

var stageRaces = func() map[uint32]bool {
	out := map[uint32]bool{}
	for _, def := range stageDefs {
		for _, race := range def.races {
			out[race] = true
		}
	}
	return out
}()

// wantsGear tells whether the first hit on target asks for a gear line: each boss
// does, and in a rewards-only run the first target of all.
func (a *runAccum) wantsGear(target string) bool {
	if a.rewardsOnly {
		return len(a.gearAts) == 0
	}
	return stageRaces[a.races[target]]
}

// observeLine is observe for a recorded line.
func (a *runAccum) observeLine(line []byte) {
	if bytes.HasPrefix(line, []byte(gearLinePrefix)) {
		var g struct{ At int64 }
		if json.Unmarshal(line, &g) == nil {
			a.gearAts = append(a.gearAts, g.At)
		}
		return
	}
	if e := decodeDungeonEvent(line); e != nil {
		a.observe(e)
	}
}

// gearDuring is the time of the first gear line in [start, end], 0 when none is.
func (a *runAccum) gearDuring(start, end int64) int64 {
	for _, at := range a.gearAts {
		if at >= start && at <= end {
			return at
		}
	}
	return 0
}

// gearDue is when a boss was first hit since the last gear line, 0 when none was.
func (d *dungeonLog) gearDue() int64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.fd == nil || d.accum == nil {
		return 0
	}
	return d.accum.gearDue
}

// writeGear answers gearDue; without events it only marks it as done.
func (d *dungeonLog) writeGear(at int64, name string, events []event.IEvent) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.fd == nil || d.accum == nil || d.accum.gearDue != at {
		return // another run was opened in between
	}
	d.accum.gearDue = 0
	if len(events) == 0 {
		return
	}
	b, err := json.Marshal(battleGear{Kind: "gear", At: at, Name: name, Events: events})
	if err != nil {
		logger.Println("dungeon-log: gear not written:", err)
		return
	}
	if _, err := d.fd.Write(append(b, '\n')); err != nil {
		logger.Println("dungeon-log write failed:", err)
		d.closeLocked()
		return
	}
	d.accum.gearAts = append(d.accum.gearAts, at)
}

// recordBattleGear adds the gear to the run file when a boss was just hit. The
// file never takes the publisher's lock, so it is asked and answered from here.
func (t *eventPublisher) recordBattleGear() {
	at := t.dgnLog.gearDue()
	if at == 0 {
		return
	}
	var events []event.IEvent
	t.Lock()
	name := t.ownerName
	// Without a profile a code would claim "none" for what was never read.
	if t.ownerProfile != nil {
		events = t.ownerGearLocked(at)
		if t.ownerConds != nil {
			events = append(events, t.ownerConditionsEventLocked(at))
		}
	}
	t.Unlock()
	t.dgnLog.writeGear(at, name, events)
}

// httpHandlerBattleGear returns the gear line of a record taken at `at`.
func httpHandlerBattleGear(w http.ResponseWriter, r *http.Request) {
	at, err := strconv.ParseInt(r.URL.Query().Get("at"), 10, 64)
	p, _, ok := resolveBattleFile(r.URL.Query().Get("file"))
	if err != nil || !ok {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	rc, err := openBattleFile(p)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	defer rc.Close()
	want := []byte(gearLinePrefix + strconv.FormatInt(at, 10) + ",")
	br := bufio.NewReaderSize(rc, 1<<20)
	for {
		line, err := br.ReadBytes('\n')
		if bytes.HasPrefix(line, want) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(line)
			return
		}
		if err != nil {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
	}
}
