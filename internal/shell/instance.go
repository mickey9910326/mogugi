// Package shell runs the native UI as a child process of the backend.
package shell

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/sys/windows"
)

// ErrRunning means this data dir already has a mogugi, which was asked to
// show its window.
var ErrRunning = errors.New("already running")

// Instance is the single-instance lock of one data dir. The event doubles as
// the lock and as the "show your window" signal of a second start.
type Instance struct{ event windows.Handle }

func eventName(dataDir string) string {
	sum := sha256.Sum256([]byte(strings.ToLower(dataDir)))
	return `Local\mogugi-slint-` + hex.EncodeToString(sum[:6])
}

// Acquire takes the lock or returns ErrRunning.
func Acquire(dataDir string) (*Instance, error) {
	name, err := windows.UTF16PtrFromString(eventName(dataDir))
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateEvent(nil, 0, 0, name)
	if errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		defer windows.CloseHandle(h)
		if err := windows.SetEvent(h); err != nil {
			return nil, fmt.Errorf("signal the running instance: %w", err)
		}
		return nil, ErrRunning
	}
	if err != nil {
		return nil, err
	}
	return &Instance{h}, nil
}

// OnShow calls f for every later start; it lasts as long as the process.
func (i *Instance) OnShow(f func()) {
	go func() {
		for {
			if ev, err := windows.WaitForSingleObject(i.event, windows.INFINITE); err != nil || ev != windows.WAIT_OBJECT_0 {
				return
			}
			f()
		}
	}()
}

// Dialog shows an error the user has to see before the program ends.
func Dialog(msg string) {
	text, err := windows.UTF16PtrFromString(msg)
	if err != nil {
		return
	}
	title, _ := windows.UTF16PtrFromString("mogugi")
	_, _ = windows.MessageBox(0, text, title, windows.MB_OK|windows.MB_ICONERROR|windows.MB_SETFOREGROUND)
}
