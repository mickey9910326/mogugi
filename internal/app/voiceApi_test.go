package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// A page of another site, or another computer, must not touch the voices.
func TestVoicePostsOnlyFromThisComputer(t *testing.T) {
	for name, c := range map[string]struct {
		addr, host, ct string
		want           bool
	}{
		"own window":   {"127.0.0.1:5", "127.0.0.1:8030", "application/json", true},
		"simple form":  {"127.0.0.1:5", "127.0.0.1:8030", "text/plain", false},
		"no type":      {"127.0.0.1:5", "127.0.0.1:8030", "", false},
		"lan":          {"192.168.1.5:5", "192.168.1.2:8030", "application/json", false},
		"rebound name": {"127.0.0.1:5", "evil.example:8030", "application/json", false},
	} {
		r := httptest.NewRequest(http.MethodPost, "/api/voice/clear", nil)
		r.RemoteAddr, r.Host = c.addr, c.host
		r.Header.Set("Content-Type", c.ct)
		if got := requireLocalJSON(httptest.NewRecorder(), r); got != c.want {
			t.Errorf("%s: %v", name, got)
		}
	}
}
