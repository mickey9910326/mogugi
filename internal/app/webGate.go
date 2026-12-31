package app

import (
	"context"
	"net/http"
	"strings"
	"time"
)

// uiHeader marks requests of mogugi's own window (native/src/engine.rs). It is
// a switch, not access control.
const uiHeader = "X-Mogugi-Ui"

// webGatePoll is how soon an open page is cut off after the switch.
const webGatePoll = time.Second

const webOffPage = `<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>MOGUGI</title>
<style>body{background:#16181d;color:#e6e6e6;font:16px/1.8 "Microsoft JhengHei UI",sans-serif;display:grid;place-content:center;min-height:90vh;text-align:center}</style>
<h1>網頁版沒有開啟</h1>
<p>要用瀏覽器看，請到 MOGUGI 視窗的「設定」，把「使用網頁版」改成「是」，再重新整理這一頁。</p>
</html>
`

func webEnabled() bool {
	appCfgMu.Lock()
	defer appCfgMu.Unlock()
	return dpsMode(appCfg.DpsDisplay) == DpsDisplayWeb
}

// webGate turns browsers away while the web page is off in the settings. The
// window shares the port, so the port itself stays open.
func webGate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Another mogugi probes the first; the about tab opens the second.
		open := r.URL.Path == "/api/instance" || r.URL.Path == "/licenses.txt"
		if open || r.Header.Get(uiHeader) != "" {
			next.ServeHTTP(w, r)
			return
		}
		if !webEnabled() {
			w.Header().Set("Cache-Control", "no-store")
			if r.URL.Path == "/ws" || strings.HasPrefix(r.URL.Path, "/api/") {
				writeConfigError(w, http.StatusForbidden, "網頁版沒有開啟")
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(webOffPage))
			return
		}
		if r.URL.Path == "/ws" {
			ctx, cancel := context.WithCancel(r.Context())
			defer cancel()
			go cancelOnceWebOff(ctx, cancel)
			r = r.WithContext(ctx)
		}
		next.ServeHTTP(w, r)
	})
}

func cancelOnceWebOff(ctx context.Context, cancel context.CancelFunc) {
	t := time.NewTicker(webGatePoll)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if !webEnabled() {
				cancel()
				return
			}
		}
	}
}
