package app

import "testing"

func TestShouldTrim(t *testing.T) {
	const mb = 1 << 20
	for _, c := range []struct {
		name       string
		held, live uint64
		want       bool
	}{
		{"small heap", 30 * mb, 5 * mb, false},
		{"after a burst", 1100 * mb, 90 * mb, true},
		{"normal headroom", 120 * mb, 100 * mb, false},
		{"live above held", 10 * mb, 20 * mb, false},
	} {
		if got := shouldTrim(c.held, c.live); got != c.want {
			t.Errorf("%s: got %v", c.name, got)
		}
	}
}

func TestHeapUsageReads(t *testing.T) {
	held, _ := heapUsage()
	if held == 0 {
		t.Fatal("held heap reads 0")
	}
}
