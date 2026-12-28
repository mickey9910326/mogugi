package app

import (
	"strconv"

	"github.com/mickey9910326/mogugi/lib/util"
)

const (
	clockFollowMs    = 500         // a sample this close to the estimate is drift
	clockAgreeMs     = 100         // two casts agreeing this closely confirm a jump
	clockSameCastMs  = 1000        // starts closer than this are one cast (a buff group lands within ms)
	clockReportMs    = 50          // estimate moves smaller than this are not reported
	clockCandidateMs = 10 * 60_000 // candidates older than this are dropped
)

type clockCandidate struct {
	captureMs, startMs, sampleMs int64
	fixedCC                      uint32 // the condition of a fixed-duration sample, else 0
}

// agrees reports whether a sample confirms this candidate. Two casts of one fixed-duration
// condition do not: a patch that changes its duration would look like a clock jump.
func (k clockCandidate) agrees(sampleMs int64, fixedCC uint32) bool {
	return abs64(k.sampleMs-sampleMs) <= clockAgreeMs && (fixedCC == 0 || k.fixedCC != fixedCC)
}

// serverClock tracks the game server's clock minus the local one from the start
// time of freshly cast conditions. Not safe for concurrent use.
type serverClock struct {
	estimate   int64
	calibrated bool
	candidates []clockCandidate
}

func abs64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}

// observe feeds one fresh-cast sample; captureMs is the packet capture time (Unix ms),
// startMs the server cast start (MCAGT, Unix ms). Returns true when the estimate changed by > 50ms.
func (c *serverClock) observe(captureMs, startMs int64) bool {
	return c.observeFixed(captureMs, startMs, 0)
}

// observeFixed is observe for a cast start worked out from the known duration of
// condition fixedCC; 0 means the packet carried the start itself.
func (c *serverClock) observeFixed(captureMs, startMs int64, fixedCC uint32) bool {
	sample := startMs - captureMs

	kept := c.candidates[:0]
	for _, k := range c.candidates {
		if captureMs-k.captureMs <= clockCandidateMs {
			kept = append(kept, k)
		}
	}
	c.candidates = kept

	if !c.calibrated {
		c.estimate, c.calibrated = sample, true
		c.candidates = c.candidates[:0]
		return true
	}
	if abs64(sample-c.estimate) <= clockFollowMs {
		return c.set(sample)
	}

	// Far from the estimate: a resend of an old buff, or a real jump. Only two
	// different casts agreeing with each other confirm the jump.
	for _, k := range c.candidates {
		if abs64(k.startMs-startMs) < clockSameCastMs {
			return false
		}
	}
	for _, k := range c.candidates {
		if k.agrees(sample, fixedCC) {
			c.candidates = c.candidates[:0]
			return c.set(sample)
		}
	}
	c.candidates = append(c.candidates, clockCandidate{captureMs, startMs, sample, fixedCC})
	return false
}

// observeNow feeds the server's own current time, sent on login, channel
// change and summons. It overrides everything else at once: a new channel may run another clock.
func (c *serverClock) observeNow(captureMs, nowMs int64) bool {
	first := !c.calibrated
	c.calibrated = true
	c.candidates = c.candidates[:0]
	return c.set(nowMs-captureMs) || first
}

// observeSong feeds a bard song's cast start. Songs are less trustworthy than
// conditions with SDUR, so until calibrated two songs from different casts must
// agree; afterwards a song is an ordinary sample.
func (c *serverClock) observeSong(captureMs, startMs int64) bool {
	if c.calibrated {
		return c.observe(captureMs, startMs)
	}
	sample := startMs - captureMs
	kept := c.candidates[:0]
	for _, k := range c.candidates {
		if captureMs-k.captureMs <= clockCandidateMs {
			kept = append(kept, k)
		}
	}
	c.candidates = kept
	for _, k := range c.candidates {
		if abs64(k.startMs-startMs) >= clockSameCastMs && abs64(k.sampleMs-sample) <= clockAgreeMs {
			c.estimate, c.calibrated = sample, true
			c.candidates = c.candidates[:0]
			return true
		}
	}
	c.candidates = append(c.candidates, clockCandidate{captureMs, startMs, sample, 0})
	return false
}

func (c *serverClock) set(v int64) bool {
	changed := abs64(v-c.estimate) > clockReportMs
	c.estimate = v
	return changed
}

// offsetMs is server − local; ok is false until calibrated.
func (c *serverClock) offsetMs() (int64, bool) {
	return c.estimate, c.calibrated
}

// toLocalSec converts a server Unix ms expiry to local Unix seconds; 0 means no expiry.
func (c *serverClock) toLocalSec(serverMs int64) float64 {
	if serverMs == 0 {
		return 0
	}
	if serverMs == util.NoExpiryMs {
		return float64(util.NoExpiryMs) / 1000 // far-future sentinel, never offset-shifted
	}
	return float64(serverMs-c.estimate) / 1000
}

var clockSongCCIds = map[uint32]bool{192: true, 193: true, 194: true, 680: true, 681: true}

// fixedCastMs lists conditions whose every cast lasts the same time, whoever casts it
// (measured on 2026-12 captures: 99%+ of casts, 5+ players each). Expiry minus duration
// is the cast start, so they calibrate the clock without a timed buff or a song around.
var fixedCastMs = map[uint32]int64{
	234: 12_000, 239: 6_000, 321: 20_000, 323: 7_000, 360: 10_000, 465: 10_000,
	516: 10_000, 595: 5_000, 630: 10_000, 672: 20_000, 796: 5_000, 807: 8_000,
	838: 15_000, 887: 10_000, 897: 30_000, 947: 5_000, 1001: 5_000, 1002: 10_000,
	1003: 5_000, 1004: 3_000, 1009: 5_000, 1079: 20_000, 1098: 30_000, 1108: 7_000,
	1174: 10_000, 1180: 15_000, 1189: 8_000,
	1204: 7_000, // 激流
	1221: 5_000,
	1224: 10_000, // 流轉
}

// fixedCastStart works out the cast start (server Unix ms) of a fixed-duration condition.
func fixedCastStart(ccId uint32, disableAtMs int64) (startMs int64, ok bool) {
	dur, ok := fixedCastMs[ccId]
	if !ok || disableAtMs == 0 || disableAtMs == util.NoExpiryMs {
		return 0, false
	}
	return disableAtMs - dur, true
}

// sampleFromParams extracts the cast start (Unix ms). A condition qualifies when MCAGT,
// SDUR and SBT are all present and SBT−MCAGT == SDUR; a bard song (song is true) has no
// SDUR and qualifies when SBT > MCAGT.
func sampleFromParams(ccId uint32, params map[string]string) (startMs int64, song, ok bool) {
	song = clockSongCCIds[ccId]
	keys := []string{"MCAGT", "SDUR", "SBT"}
	if song {
		keys = []string{"MCAGT", "SBT"}
	}
	v := make([]uint64, len(keys))
	for i, k := range keys {
		n, err := strconv.ParseUint(params[k], 10, 64)
		if err != nil {
			return 0, false, false
		}
		v[i] = n
	}
	start, sbt := v[0], v[len(v)-1]
	if song {
		if sbt <= start {
			return 0, false, false
		}
	} else if sbt < start || sbt-start != v[1] {
		return 0, false, false
	}
	return util.MabiTimeUnixMilli(start), song, true
}
