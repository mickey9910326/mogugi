package app

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func setDpsDisplay(t *testing.T, mode string) {
	t.Helper()
	set := func(m string) string {
		appCfgMu.Lock()
		defer appCfgMu.Unlock()
		old := appCfg.DpsDisplay
		appCfg.DpsDisplay = m
		return old
	}
	old := set(mode)
	t.Cleanup(func() { set(old) })
}

func gateGet(h http.Handler, path string, ui bool) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodGet, path, nil)
	if ui {
		r.Header.Set(uiHeader, "1")
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, r)
	return rec
}

func TestWebGateFollowsTheSetting(t *testing.T) {
	h := webGate(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) }))
	paths := []string{"/", "/index.html", "/ws", "/api/config", "/api/license/status", "/db/mabi_tw.sqlite"}

	setDpsDisplay(t, DpsDisplayDesktop)
	for _, p := range paths {
		if c := gateGet(h, p, false).Code; c != http.StatusForbidden {
			t.Errorf("web off, browser %s: %d", p, c)
		}
		if c := gateGet(h, p, true).Code; c != http.StatusTeapot {
			t.Errorf("web off, window %s: %d", p, c)
		}
	}
	// Another mogugi probes the first; the about tab opens the second in the browser.
	for _, p := range []string{"/api/instance", "/licenses.txt"} {
		if c := gateGet(h, p, false).Code; c != http.StatusTeapot {
			t.Errorf("web off, open route %s: %d", p, c)
		}
	}

	setDpsDisplay(t, DpsDisplayWeb)
	for _, p := range paths {
		if c := gateGet(h, p, false).Code; c != http.StatusTeapot {
			t.Errorf("web on, browser %s: %d", p, c)
		}
	}
}

func TestWebGatePageSaysHowToTurnItOn(t *testing.T) {
	setDpsDisplay(t, "")
	rec := gateGet(webGate(http.NotFoundHandler()), "/", false)
	if !strings.Contains(rec.Body.String(), "使用網頁版") || !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("%q %s", rec.Header().Get("Content-Type"), rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("the notice must not outlive the switch in the browser cache")
	}
}

// An open page holds one long request, its socket.
func TestWebGateEndsOpenRequestsOnceOff(t *testing.T) {
	setDpsDisplay(t, DpsDisplayWeb)
	for _, ui := range []bool{false, true} {
		setDpsDisplay(t, DpsDisplayWeb)
		started, ended := make(chan struct{}), make(chan struct{})
		h := webGate(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			close(started)
			<-r.Context().Done()
			close(ended)
		}))
		ctx, cancel := context.WithCancel(t.Context())
		r := httptest.NewRequest(http.MethodGet, "/ws", nil).WithContext(ctx)
		if ui {
			r.Header.Set(uiHeader, "1")
		}
		go h.ServeHTTP(httptest.NewRecorder(), r)
		<-started
		setDpsDisplay(t, DpsDisplayDesktop)
		select {
		case <-ended:
			if ui {
				t.Error("the window's socket must stay")
			}
		case <-time.After(2 * webGatePoll):
			if !ui {
				t.Error("the page's socket stayed open")
			}
		}
		cancel()
	}
}
