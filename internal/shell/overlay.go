package shell

import (
	"encoding/json"
	"sync"
	"time"

	"github.com/mickey9910326/mogugi/internal/app"
	"github.com/mickey9910326/mogugi/lib/license"
	"golang.org/x/sys/windows"
)

const overlayTopInterval = time.Second

// overlay drives the overlay window of the UI process through the core.
type overlay struct {
	core    *overlayCore
	stop    chan struct{}
	hotkeys *hookHotkeys
	gameCh  chan gameState

	mu          sync.Mutex
	stopTracker func()
}

func newOverlay(ui *UI) *overlay {
	o := &overlay{stop: make(chan struct{}), hotkeys: newHookHotkeys(), gameCh: make(chan gameState, 1)}
	hotkey, visibleHotkey, layouts := app.LoadOverlayConfig()
	say := func(name string) func() { return func() { ui.Send(name, nil) } }
	o.core = newOverlayCore(overlayDeps{
		open: func() {
			ui.Send("win:overlay-open", nil)
			ui.Send("win:overlay-through", o.core.State().Locked)
		},
		close:           say("win:overlay-close"),
		setBounds:       func(r rect) { ui.Send("win:overlay-bounds", [4]int{r.X, r.Y, r.W, r.H}) },
		show:            say("win:overlay-show"),
		hide:            say("win:overlay-hide"),
		raise:           say("win:overlay-raise"),
		setClickThrough: func(locked bool) { ui.Send("win:overlay-through", locked) },
		emit:            func(m OverlayStateMsg) { ui.Send("overlay:state", m) },
		// A keyboard hook: the game swallows RegisterHotKey.
		register:          o.hotkeys.Register,
		unregister:        o.hotkeys.Unregister,
		licensed:          license.Status,
		elevated:          isElevated,
		saveLayout:        app.SaveOverlayLayout,
		removeLayout:      app.RemoveOverlayLayout,
		replaceLayouts:    app.ReplaceOverlayLayouts,
		saveHotkey:        app.SaveOverlayHotkey,
		saveVisibleHotkey: app.SaveOverlayVisibleHotkey,
	}, hotkey, visibleHotkey, layouts)
	o.core.onShutdown = o.shutdown
	return o
}

// Start registers the hotkeys and follows the game window.
func (o *overlay) Start() {
	o.core.Start()
	go o.gameWorker()
	stop := startGameTracker(o.queueGame, func() { go o.core.OnGameForeground() })
	o.mu.Lock()
	o.stopTracker = stop
	o.mu.Unlock()
	go o.keepOnTop()
}

// handle runs an overlay message of the UI; false when it is none.
func (o *overlay) handle(name string, data json.RawMessage) bool {
	c := o.core
	var p map[string]any
	_ = json.Unmarshal(data, &p)
	ok := true
	switch name {
	case "overlay:get-state":
		c.CloseAllIfUnlicensed()
		c.EnsureOpen()
		c.emitState()
	case "overlay:set-layout":
		id, idOK := p["id"].(string)
		raw, _ := p["layout"].(map[string]any)
		l, lOK := parseLayout(raw)
		if ok = idOK && lOK; ok {
			c.SetLayout(id, l)
		}
	case "overlay:remove-layout":
		ok = with(p, "id", c.RemoveLayout)
	case "overlay:replace-layouts":
		c.ReplaceLayouts(parseReplacePayload(p))
	case "overlay:set-locked":
		ok = with(p, "locked", c.SetLocked)
	case "overlay:set-hidden":
		ok = with(p, "hidden", c.SetHidden)
	case "overlay:set-hotkey":
		ok = with(p, "hotkey", c.SetHotkey)
	case "overlay:set-visible-hotkey":
		ok = with(p, "hotkey", c.SetVisibleHotkey)
	default:
		return false
	}
	if !ok {
		logger.Printf("%s ignored: invalid payload %s", name, data)
	}
	return true
}

// with calls f with the field of a payload if it has the right type.
func with[T any](p map[string]any, key string, f func(T)) bool {
	v, ok := p[key].(T)
	if ok {
		f(v)
	}
	return ok
}

// parseReplacePayload reads an overlay:replace-layouts payload, skipping bad entries.
func parseReplacePayload(data any) (map[string]app.OverlayLayout, []string) {
	p, _ := data.(map[string]any)
	saves := map[string]app.OverlayLayout{}
	rawSaves, _ := p["saves"].(map[string]any)
	for id, v := range rawSaves {
		m, _ := v.(map[string]any)
		if l, ok := parseLayout(m); ok {
			saves[id] = l
		}
	}
	var removes []string
	rawRemoves, _ := p["removes"].([]any)
	for _, v := range rawRemoves {
		if s, ok := v.(string); ok {
			removes = append(removes, s)
		}
	}
	return saves, removes
}

// parseLayout reads the layout object of an overlay:set-layout payload.
func parseLayout(m map[string]any) (app.OverlayLayout, bool) {
	en, ok1 := m["enabled"].(bool)
	anchor, ok2 := m["anchor"].(string)
	x, ok3 := m["x"].(float64)
	y, ok4 := m["y"].(float64)
	w, ok5 := m["width"].(float64)
	rows, ok6 := m["maxRows"].(float64)
	if !(ok1 && ok2 && ok3 && ok4 && ok5 && ok6) {
		return app.OverlayLayout{}, false
	}
	dock, _ := m["dock"].(string)
	var order []string
	if raw, present := m["order"]; present {
		arr, isArr := raw.([]any)
		if !isArr {
			return app.OverlayLayout{}, false
		}
		for _, v := range arr {
			s, isStr := v.(string)
			if !isStr {
				return app.OverlayLayout{}, false
			}
			order = append(order, s)
		}
	}
	var frame string
	if raw, present := m["frame"]; present {
		s, isStr := raw.(string)
		if !isStr {
			return app.OverlayLayout{}, false
		}
		frame = s
	}
	return app.OverlayLayout{Enabled: en, Anchor: anchor, X: int(x), Y: int(y), Width: int(w), MaxRows: int(rows), Dock: dock, Order: order, Frame: frame}, true
}

// queueGame keeps only the newest state. The tracker calls it inside a Win32
// callback, so it must not wait for the core.
func (o *overlay) queueGame(g gameState) {
	for {
		select {
		case o.gameCh <- g:
			return
		default:
			select {
			case <-o.gameCh:
			default:
			}
		}
	}
}

func (o *overlay) gameWorker() {
	for {
		select {
		case <-o.stop:
			return
		case g := <-o.gameCh:
			o.core.OnGame(g)
		}
	}
}

// gameIsForeground reports whether the foreground window is the game's.
func gameIsForeground() bool {
	fg := windows.GetForegroundWindow()
	if fg == 0 {
		return false
	}
	var buf [64]uint16
	n, err := windows.GetClassName(fg, &buf[0], int32(len(buf)))
	return err == nil && windows.UTF16ToString(buf[:n]) == gameClass
}

// keepOnTop re-asserts always-on-top as a safety net; the tracker also raises the
// overlay whenever the game takes the foreground or changes its window.
func (o *overlay) keepOnTop() {
	t := time.NewTicker(overlayTopInterval)
	defer t.Stop()
	for {
		select {
		case <-o.stop:
			return
		case <-t.C:
			o.core.OnTopTick(gameIsForeground())
		}
	}
}

// shutdown stops the tracker and the ticker and releases the hotkeys.
func (o *overlay) shutdown() {
	close(o.stop)
	o.mu.Lock()
	stop := o.stopTracker
	o.mu.Unlock()
	if stop != nil {
		stop()
	}
	o.hotkeys.Close()
}
