package shell

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"sync"

	"github.com/mickey9910326/mogugi/internal/app"
	"github.com/mickey9910326/mogugi/lib/update"
	"github.com/mickey9910326/mogugi/lib/util"
	"golang.org/x/sys/windows"
)

var logger = util.NewLogger("shell")

// windowBounds is the win:bounds message: where the user left a window.
type windowBounds struct {
	Kind string `json:"kind"` // "main" or a chart kind
	app.WindowState
}

var chartKinds = map[string]bool{"condition": true, "skill": true}

func saveBounds(b windowBounds) error {
	switch {
	case b.Width <= 0 || b.Height <= 0:
		return fmt.Errorf("invalid bounds %+v", b)
	case b.Kind == "main":
		return app.SaveWindowState(b.WindowState)
	case chartKinds[b.Kind]:
		return app.SaveChartWindowState(b.Kind, b.WindowState)
	}
	return fmt.Errorf("unknown window kind %q", b.Kind)
}

// uiArgs is the state a UI process starts with.
func uiArgs(port int) []string {
	main, hintShown := app.LoadDesktopState()
	bounds := app.LoadChartWindowStates()
	bounds["main"] = main
	b, _ := json.Marshal(bounds)
	args := []string{"--child", "--port", strconv.Itoa(port), "--gamedata", app.GameDataDir(),
		"--app-version", app.Version, "--windows", string(b)}
	if !hintShown {
		args = append(args, "--tray-hint")
	}
	return args
}

// opensBrowser reports whether switching from prev to next opens the browser.
// At startup (prev "") only with the setting for it; a switch always does.
func opensBrowser(prev, next string, autoOpen bool) bool {
	return next == "web" && prev != next && (prev != "" || autoOpen)
}

func openBrowser(port int) {
	verb, _ := windows.UTF16PtrFromString("open")
	url, _ := windows.UTF16PtrFromString(fmt.Sprintf("http://127.0.0.1:%d/", port))
	if err := windows.ShellExecute(0, verb, url, nil, nil, windows.SW_SHOWNORMAL); err != nil {
		logger.Printf("open browser failed: %v", err)
	}
}

// Run shows the windows on srv's data until the user quits or ctx ends.
func Run(ctx context.Context, srv *app.Server, inst *Instance) error {
	path, err := UIPath()
	if err != nil {
		return err
	}
	ui := &UI{Path: path, Args: func() []string { return uiArgs(srv.Port) }, Log: util.NewLogger("ui").Writer()}
	ov := newOverlay(ui)
	// The overlay window of a UI that ended is gone; the new scripts ask for it again.
	ui.OnStart = ov.core.OnWindowClosed
	ui.OnEvent = func(name string, data json.RawMessage) {
		if !ov.handle(name, data) {
			event(ui, ov, srv, name, data)
		}
	}
	app.ApplyHook = func(plan update.Plan, stagingDir string) error {
		exe, err := os.Executable()
		if err != nil {
			logger.Printf("update apply: %v", err)
			return fail(reasonRelaunch, err)
		}
		if len(plan.Data) > 0 {
			ui.Pause() // Windows replaces no database that the UI has open
		}
		err = applyAndRelaunch(exe, stagingDir, app.GameDataDir(), plan, app.CloseGameDataIcons, startDetached, ui.Stop)
		if err != nil {
			app.ReopenGameDataIcons()
			ui.Resume()
		}
		return err
	}
	followConfig(ui, srv.Port)
	inst.OnShow(ui.Show)
	ov.Start()
	defer ov.core.Shutdown()
	return ui.Run(ctx)
}

// event handles the messages of the UI that are not about the overlay.
func event(ui *UI, ov *overlay, srv *app.Server, name string, data json.RawMessage) {
	switch name {
	case "win:bounds":
		var b windowBounds
		err := json.Unmarshal(data, &b)
		if err == nil {
			err = saveBounds(b)
		}
		if err != nil {
			logger.Printf("save window state: %v", err)
		}
	case "desktop:tray-hint-ack":
		if err := app.MarkTrayHintShown(); err != nil {
			logger.Printf("save trayHintShown failed: %v", err)
		}
	case "overlay:restart-elevated":
		// The administrator prompt blocks until it is answered.
		go func() {
			if err := relaunchElevated(); err != nil {
				logger.Printf("relaunch elevated: %v", err)
				ov.core.SetElevateError(elevateErrorText(err))
				return
			}
			ui.Stop()
		}()
	case "control:open-browser":
		openBrowser(srv.Port)
	case "replay:start":
		var p struct {
			Path          string
			ImportBattles bool
		}
		if err := json.Unmarshal(data, &p); err != nil {
			logger.Printf("replay: %v", err)
			return
		}
		// Errors show in the banner of the source.
		if err := srv.Source.StartReplay(p.Path, app.ReplayOptions{ImportBattles: p.ImportBattles}); err != nil {
			logger.Printf("replay: %v", err)
		}
	case "replay:stop":
		srv.Source.StopReplay()
	}
}

// followConfig passes saved settings on and opens the browser for web mode.
func followConfig(ui *UI, port int) {
	cfg := app.CurrentConfig()
	mode := cfg.DpsDisplay
	if opensBrowser("", mode, cfg.AutoOpenBrowser) {
		openBrowser(port)
	}
	var mu sync.Mutex
	app.OnConfigChanged = func(app.ConfigSnapshot) {
		mu.Lock()
		defer mu.Unlock()
		// Read again: the calls may arrive out of order.
		latest := app.CurrentConfig()
		ui.Send("config:changed", latest.JSON)
		if opensBrowser(mode, latest.DpsDisplay, latest.AutoOpenBrowser) {
			openBrowser(port)
		}
		mode = latest.DpsDisplay
	}
}
