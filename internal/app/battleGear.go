package app

import (
	"bufio"
	"bytes"
	"encoding/json"
	"net/http"
	"strconv"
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

// battleGear is the local character as it is now, nil when it was not read yet:
// without a profile a code would claim "none" for what was never read.
func (t *eventPublisher) battleGear(at int64) *battleGear {
	t.Lock()
	defer t.Unlock()
	if t.ownerProfile == nil {
		return nil
	}
	events := t.ownerGearLocked(at)
	if t.ownerConds != nil {
		events = append(events, t.ownerConditionsEventLocked(at))
	}
	return &battleGear{Kind: "gear", At: at, Name: t.ownerName, Events: events}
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
