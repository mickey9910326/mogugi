package shell

import (
	"os"
	"syscall"
	"time"
)

const (
	ctrlCEvent     = 0
	ctrlBreakEvent = 1
	ctrlCloseEvent = 2
)

// AttachConsole reconnects stdout and stderr to the console a windowsgui build
// was started from, and calls quit on its Ctrl+C. Without a console it does nothing.
func AttachConsole(quit func()) {
	const parentProcess = ^uintptr(0) // ATTACH_PARENT_PROCESS
	k32 := syscall.NewLazyDLL("kernel32.dll")
	if r, _, _ := k32.NewProc("AttachConsole").Call(parentProcess); r == 0 {
		return
	}
	// A GUI process inherits "ignore Ctrl+C", and Go's own handler was set
	// before there was a console; this one makes the program end properly.
	setHandler := k32.NewProc("SetConsoleCtrlHandler")
	setHandler.Call(0, 0)
	setHandler.Call(syscall.NewCallback(func(ev uintptr) uintptr {
		switch ev {
		case ctrlCEvent, ctrlBreakEvent:
			quit()
			return 1
		case ctrlCloseEvent:
			// Windows ends the process once this returns; give the quit a moment.
			quit()
			time.Sleep(3 * time.Second)
			return 1
		}
		return 0
	}), 1)
	if f, err := os.OpenFile("CONOUT$", os.O_WRONLY, 0); err == nil {
		os.Stdout, os.Stderr = f, f
	}
}
