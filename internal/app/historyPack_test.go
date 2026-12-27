package app

import (
	"context"
	"encoding/json"
	"math"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"golang.org/x/net/websocket"
)

func condAt(at int64, id string, cc uint32) event.IEvent {
	return &event.EventCharacterConditionEnable{
		EventBase: event.EventBase{EventId: event.EventIdCharacterConditionEnable, At: at, Id: id},
		CCId:      cc, DisableAt: 9000, Params: map[string]string{"B": "<2>", "A": "1"},
	}
}

// fight publishes n damage events and one condition at `at`.
func fight(p *eventPublisher, at int64, n int, cc uint32) {
	p.publish(condAt(at, "7", cc))
	for i := 0; i < n; i++ {
		p.publish(dmgAt(at))
	}
	p.flushNow()
}

func waitPacked(t *testing.T, p *eventPublisher) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(2 * time.Millisecond) {
		p.Lock()
		_, _, left := p.hist.unpacked()
		busy := p.histPacking
		p.Unlock()
		if !left && !busy {
			return
		}
	}
	t.Fatal("history never got compressed")
}

func TestPackedChunkKeepsTheExactJSON(t *testing.T) {
	evs := []event.IEvent{condAt(1, "7", 5), dmgAt(2), condAt(3, "7", 5), ownerAt(4, "9")}
	want, _ := json.Marshal(evs)
	pc, err := packChunk(evs, map[condKey]bool{})
	if err != nil {
		t.Fatal(err)
	}
	got, err := pc.text()
	if err != nil || string(got) != string(want) {
		t.Fatalf("text = %s (%v), want %s", got, err, want)
	}
	if len(pc.enables) != 1 || pc.enables[0] != (condKey{"7", 5}) {
		t.Fatalf("enables = %v", pc.enables)
	}
}

func TestOnlyFinishedSegmentsArePacked(t *testing.T) {
	_, p, _ := sourceFixture(t)
	fight(p, 1000, 3000, 1)
	fight(p, 2000, 3000, 2)
	waitPacked(t, p)
	p.Lock()
	defer p.Unlock()
	if s := p.hist.segs[0]; s.packed == nil || s.events != nil {
		t.Fatal("the finished fight is not compressed")
	}
	if s := p.hist.segs[1]; s.packed != nil || len(s.events) == 0 {
		t.Fatal("the running fight must stay readable")
	}
}

func TestWsClientGetsPackedHistoryAsPlainEvents(t *testing.T) {
	_, p, _ := sourceFixture(t)
	const n = 4500 // more than two chunks
	fight(p, 1000, n, 1)
	fight(p, 2000, 10, 2)
	waitPacked(t, p)

	srv := httptest.NewServer(websocket.Handler(websocketHandler(p)))
	defer srv.Close()
	ws, err := websocket.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/?history=1", "", srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	_ = ws.SetDeadline(time.Now().Add(10 * time.Second))
	perFight := map[int64]int{}
	last := int64(0)
	for perFight[1000]+perFight[2000] < n+10 {
		var evs []struct {
			EventId event.EventId
			At      int64
		}
		if err := websocket.JSON.Receive(ws, &evs); err != nil {
			t.Fatalf("after %v: %v", perFight, err)
		}
		for _, e := range evs {
			if e.EventId == event.EventIdPackedHistory {
				t.Fatal("a packed chunk reached the client")
			}
			if e.EventId == event.EventIdDamage {
				if e.At < last {
					t.Fatal("events out of order")
				}
				last = e.At
				perFight[e.At]++
			}
		}
	}
	if perFight[1000] != n || perFight[2000] != 10 {
		t.Fatalf("damage per fight = %v", perFight)
	}
}

func TestEvictedPackedSegmentKeepsItsOwner(t *testing.T) {
	var h eventHistory
	h.append([]event.IEvent{ownerAt(1, "1"), dmgAt(1)})
	h.startSegment(100, false)
	h.append([]event.IEvent{dmgAt(100)})
	pc, _ := packChunk(h.segs[0].events[0], map[condKey]bool{})
	h.setPacked(h.segs[0].seq, []*packedChunk{pc})
	h.setBudget(1)
	h.append([]event.IEvent{dmgAt(101)})
	if len(h.segs) != 1 || h.lostOwner == nil {
		t.Fatalf("segments = %d, lostOwner = %v", len(h.segs), h.lostOwner)
	}
}

func TestSetPackedIgnoresAnOldSource(t *testing.T) {
	var h eventHistory
	h.append([]event.IEvent{dmgAt(1)})
	old := h.segs[0].seq
	h.reset()
	h.append([]event.IEvent{dmgAt(1)})
	h.setPacked(old, []*packedChunk{{}})
	if h.segs[0].packed != nil {
		t.Fatal("a segment of the previous source was swapped in")
	}
}

func TestSnapshotDedupeSeesPackedConditions(t *testing.T) {
	pc, _ := packChunk([]event.IEvent{condAt(5, "7", 803)}, map[condKey]bool{})
	got := dedupeSnapshotConditions([]event.IEvent{condAt(1, "7", 803), condAt(1, "7", 516)}, [][]event.IEvent{{pc}}, 3)
	if len(got) != 1 || got[0].(*event.EventCharacterConditionEnable).CCId != 516 {
		t.Fatalf("kept %v, want only 516", got)
	}
}

func TestUnpackableSegmentStaysAsIs(t *testing.T) {
	_, p, _ := sourceFixture(t)
	p.publish(&event.EventDamage{EventBase: event.EventBase{EventId: event.EventIdDamage, At: 1000, Id: "1"}, Damage: float32(math.NaN())})
	fight(p, 1000, 3000, 1)
	fight(p, 2000, 1, 2)
	waitPacked(t, p)
	ch := make(chan []event.IEvent, 100)
	p.addClientWithHistory(context.Background(), ch, historyOpts{})
	if got := len(damages(drainAll(ch)...)); got != 3002 {
		t.Fatalf("damages = %d, want 3002", got)
	}
}
