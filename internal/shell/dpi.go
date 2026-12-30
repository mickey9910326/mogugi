package shell

import "golang.org/x/sys/windows"

// SetDPIAware makes Windows report window positions in real pixels, as the UI
// uses them; without it the overlay misses the game on a scaled monitor.
// Call it before anything else touches a window.
func SetDPIAware() {
	const perMonitorV2 = ^uintptr(3) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
	set := windows.NewLazySystemDLL("user32.dll").NewProc("SetProcessDpiAwarenessContext")
	if set.Find() == nil {
		set.Call(perMonitorV2)
	}
}
