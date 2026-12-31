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
// character was on entering the dungeon. The UI makes the code from it.
type battleGear struct {
	Kind   string `json:"Kind"` // always "gear"
	At     int64  `json:"At"`
	Name   string `json:"Name"`
	Events any    `json:"Events"`
}

// gearLinePrefix tells the line from the others without parsing it.
const gearLinePrefix = `{"Kind":"gear","At":`

// observeLine is observe for a recorded line.
func (a *runAccum) observeLine(line []byte) {
	if bytes.HasPrefix(line, []byte(gearLinePrefix)) {
		var g struct{ At int64 }
		if json.Unmarshal(line, &g) == nil {
			a.gearAt = g.At
		}
		return
	}
	if e := decodeDungeonEvent(line); e != nil {
		a.observe(e)
	}
}

// gearDue is when the run was entered, 0 once its gear line is written.
func (d *dungeonLog) gearDue() int64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.fd == nil || d.accum == nil {
		return 0
	}
	return d.accum.gearDue
}

// writeGear answers gearDue.
func (d *dungeonLog) writeGear(at int64, name string, events []event.IEvent) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.fd == nil || d.accum == nil || d.accum.gearDue != at {
		return // another run was opened in between
	}
	d.accum.gearDue = 0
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
	d.accum.gearAt = at
}

// recordBattleGear adds the gear to a run file that has none yet. Called on entry,
// and with each batch in case the character was not read by then. The file never
// takes the publisher's lock, so it is asked and answered from here.
func (t *eventPublisher) recordBattleGear() {
	at := t.dgnLog.gearDue()
	if at == 0 {
		return
	}
	t.Lock()
	// Without a profile a code would claim "none" for what was never read.
	if t.ownerProfile == nil {
		t.Unlock()
		return
	}
	name, events := t.ownerName, t.ownerGearLocked(at)
	if t.ownerConds != nil {
		events = append(events, t.ownerConditionsEventLocked(at))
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
