// Package shell runs the native UI as a child process of the backend.
package shell

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

const asfwAny = ^uintptr(0)

var allowForeground = windows.NewLazySystemDLL("user32.dll").NewProc("AllowSetForegroundWindow")

// ErrRunning means this data dir already has a mogugi, which was asked to
// show its window.
var ErrRunning = errors.New("already running")

// Instance is the single-instance lock of one data dir. The event doubles as
// the lock and as the "show your window" signal of a second start.
type Instance struct{ event windows.Handle }

func eventName(dataDir string) string {
	sum := sha256.Sum256([]byte(strings.ToLower(dataDir)))
	return `Local\mogugi-ui-` + hex.EncodeToString(sum[:6])
}

// openToAll lets a normal start signal an instance that runs as administrator;
// the default rights of its event would refuse that.
func openToAll() (*windows.SecurityAttributes, error) {
	sd, err := windows.SecurityDescriptorFromString("D:(A;;GA;;;WD)S:(ML;;NW;;;LW)")
	if err != nil {
		return nil, err
	}
	sa := &windows.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(*sa))
	return sa, nil
}

// Acquire takes the lock or returns ErrRunning.
func Acquire(dataDir string) (*Instance, error) {
	name, err := windows.UTF16PtrFromString(eventName(dataDir))
	if err != nil {
		return nil, err
	}
	sa, err := openToAll()
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateEvent(sa, 0, 0, name)
	if errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		defer windows.CloseHandle(h)
		// This start holds the right to the foreground; the other one needs it.
		allowForeground.Call(asfwAny)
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
