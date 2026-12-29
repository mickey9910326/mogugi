package app

import (
	"slices"
	"time"
)

// dungeonIdleEnd: no game packet for this long means the game closed or lost
// its connection, so the run is over even though no map change said so.
const dungeonIdleEnd = 2 * time.Minute

// inLiveDungeon reports whether the live game is inside a dungeon run,
// including the classic dungeons that EventZone does not count.
func (t *eventPublisher) inLiveDungeon(now time.Time) bool {
	t.Lock()
	idle := now.Sub(t.lastRealPacketAt)
	classic := !t.readOnly.Load() && t.classicRun != nil && slices.Contains(t.classicRun.regions, t.lastRegion)
	t.Unlock()
	if idle > dungeonIdleEnd {
		return false
	}
	zone := t.liveZoneEvt.Load()
	return classic || (zone != nil && zone.InDungeon)
}
