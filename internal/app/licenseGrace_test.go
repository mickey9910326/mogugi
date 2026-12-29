package app

import (
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
)

func TestInLiveDungeon(t *testing.T) {
	p := newTestPublisher()
	now := time.Now()
	p.lastRealPacketAt = now
	check := func(step string, want bool) {
		t.Helper()
		if got := p.inLiveDungeon(now); got != want {
			t.Fatalf("%s: inLiveDungeon=%v want %v", step, got, want)
		}
	}
	check("before any region", false)
	p.handleSetLocation(setLocationPacket(1, 35011))
	check("dynamic dungeon", true)
	p.handleSetLocation(setLocationPacket(1, 35013))
	check("next map of the same run", true)
	if p.inLiveDungeon(now.Add(dungeonIdleEnd + time.Second)) {
		t.Fatal("game gone: want the run to be over")
	}
	p.handleSetLocation(setLocationPacket(1, 3100))
	check("left", false)

	p.classicRun = &classicDungeon{name: "tircho_alby_dungeon", regions: []uint32{10001, 10002}}
	check("classic dungeon announced, not entered", false)
	p.handleSetLocation(setLocationPacket(1, 10001))
	check("classic dungeon", true)
	p.handleSetLocation(setLocationPacket(1, 3100))
	check("left the classic dungeon", false)
}

// Watching a replay must neither start nor end the live run.
func TestInLiveDungeonIgnoresReplay(t *testing.T) {
	p := newTestPublisher()
	now := time.Now()
	p.lastRealPacketAt = now
	p.liveZoneEvt.Store(&event.EventZone{InDungeon: false})
	p.readOnly.Store(true)
	p.handleSetLocation(setLocationPacket(1, 35011))
	if p.inLiveDungeon(now) {
		t.Fatal("a replayed dungeon counted as the live one")
	}
}
