package app

import (
	"context"
	"runtime/debug"
	"runtime/metrics"
	"time"
)

const (
	memTrimEvery = 30 * time.Second
	memTrimSlack = 32 << 20
)

// shouldTrim reports whether the heap holds much more than its live objects,
// beyond the headroom the GC normally works with.
func shouldTrim(held, live uint64) bool {
	return held > live+live/2+memTrimSlack
}

// heapUsage returns the heap memory held from the OS and the live bytes as of
// the last GC.
func heapUsage() (held, live uint64) {
	s := []metrics.Sample{
		{Name: "/memory/classes/heap/objects:bytes"},
		{Name: "/memory/classes/heap/unused:bytes"},
		{Name: "/memory/classes/heap/free:bytes"},
		{Name: "/gc/heap/live:bytes"},
	}
	metrics.Read(s)
	return s[0].Value.Uint64() + s[1].Value.Uint64() + s[2].Value.Uint64(), s[3].Value.Uint64()
}

// trimMemory gives heap left over from bursts (startup, replays) back to the
// OS; the runtime's own scavenger was seen to keep hundreds of MB.
func trimMemory(ctx context.Context) {
	t := time.NewTicker(memTrimEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if shouldTrim(heapUsage()) {
				debug.FreeOSMemory()
			}
		}
	}
}
