//go:build windows

package main

import (
	"errors"
	"fmt"
	"hash/crc32"
	"image/png"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const desktopName = "mogugi_tool_bench"

var (
	user32           = windows.NewLazySystemDLL("user32.dll")
	createDesktop    = user32.NewProc("CreateDesktopW")
	setThreadDesktop = user32.NewProc("SetThreadDesktop")
	getWindowRect    = user32.NewProc("GetWindowRect")
	getDpiForWindow  = user32.NewProc("GetDpiForWindow")
	setDpiAwareness  = user32.NewProc("SetProcessDpiAwarenessContext")
	postMessage      = user32.NewProc("PostMessageW")
	getMemoryInfo    = windows.NewLazySystemDLL("kernel32.dll").NewProc("K32GetProcessMemoryInfo")
)

// useHiddenDesktop makes a desktop no monitor shows and moves this thread there.
func useHiddenDesktop() error {
	// Or Windows would scale the places this program clicks at.
	const perMonitorAwareV2 = ^uintptr(3)
	if ok, _, err := setDpiAwareness.Call(perMonitorAwareV2); ok == 0 {
		return fmt.Errorf("SetProcessDpiAwarenessContext: %w", err)
	}
	const genericAll = 0x10000000
	name, err := windows.UTF16PtrFromString(desktopName)
	if err != nil {
		return err
	}
	h, _, err := createDesktop.Call(uintptr(unsafe.Pointer(name)), 0, 0, 0, genericAll, 0)
	if h == 0 {
		return fmt.Errorf("CreateDesktop: %w", err)
	}
	if ok, _, err := setThreadDesktop.Call(h); ok == 0 {
		return fmt.Errorf("SetThreadDesktop: %w", err)
	}
	return nil
}

// app is a running mogugi: the backend and its child, the UI.
type app struct {
	backend, ui windows.Handle
	pid         uint32
	window      windows.HWND
	begun       time.Time
	shown       time.Duration
	shots       string
}

func startApp(exe, replay, data, gamedata string) (*app, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close()

	shots := filepath.Join(data, "shots")
	if err := os.Mkdir(shots, 0o755); err != nil {
		return nil, err
	}
	env := []string{"MOGUGI_DATA_DIR=" + data, "MOGUGI_GAMEDATA_DIR=" + gamedata, "MOGUGI_UI_SNAPSHOTS=" + shots}
	for _, e := range os.Environ() {
		if !strings.HasPrefix(strings.ToUpper(e), "MOGUGI_") {
			env = append(env, e)
		}
	}
	block := windows.StringToUTF16(strings.Join(env, "\x01") + "\x01")
	for i, c := range block {
		if c == 1 {
			block[i] = 0
		}
	}
	cmd, err := windows.UTF16PtrFromString(windows.ComposeCommandLine([]string{exe, "--port", fmt.Sprint(port), "--replay", replay}))
	if err != nil {
		return nil, err
	}
	desktop, err := windows.UTF16PtrFromString(desktopName)
	if err != nil {
		return nil, err
	}
	si := windows.StartupInfo{Desktop: desktop}
	si.Cb = uint32(unsafe.Sizeof(si))
	var pi windows.ProcessInformation
	a := &app{begun: time.Now(), shots: shots}
	if err := windows.CreateProcess(nil, cmd, nil, nil, false, windows.CREATE_UNICODE_ENVIRONMENT, &block[0], nil, &si, &pi); err != nil {
		return nil, err
	}
	windows.CloseHandle(pi.Thread)
	a.backend, a.pid = pi.Process, pi.ProcessId
	for time.Since(a.begun) < 20*time.Second {
		if a.findWindow() {
			a.shown = time.Since(a.begun)
			return a, nil
		}
		time.Sleep(5 * time.Millisecond)
	}
	a.stop()
	return nil, errors.New("等不到主視窗")
}

func (a *app) uiPid() uint32 {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(snap)
	e := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if e.ParentProcessID == a.pid {
			return e.ProcessID
		}
	}
	return 0
}

func (a *app) findWindow() bool {
	pid := a.uiPid()
	if pid == 0 {
		return false
	}
	if a.ui == 0 {
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_TERMINATE|windows.SYNCHRONIZE, false, pid)
		if err != nil {
			return false
		}
		a.ui = h
	}
	cb := windows.NewCallback(func(h windows.HWND, _ uintptr) uintptr {
		var owner uint32
		windows.GetWindowThreadProcessId(h, &owner)
		if owner == pid && windows.IsWindowVisible(h) {
			// The overlay and helper windows are not this wide.
			if r := windowRect(h); r.Right-r.Left > 600 {
				a.window = h
				return 0
			}
		}
		return 1
	})
	_ = windows.EnumWindows(cb, nil)
	return a.window != 0
}

func windowRect(h windows.HWND) (r windows.Rect) {
	getWindowRect.Call(uintptr(h), uintptr(unsafe.Pointer(&r)))
	return r
}

// stop ends the UI as closing it does, which ends the backend.
func (a *app) stop() {
	if a.ui != 0 {
		_ = windows.TerminateProcess(a.ui, 0)
	}
	if ev, _ := windows.WaitForSingleObject(a.backend, 5000); ev != windows.WAIT_OBJECT_0 {
		_ = windows.TerminateProcess(a.backend, 1)
		_, _ = windows.WaitForSingleObject(a.backend, 5000)
	}
	windows.CloseHandle(a.backend)
	windows.CloseHandle(a.ui)
}

func (a *app) waitUntil(d time.Duration) { time.Sleep(time.Until(a.begun.Add(d))) }

// memory is the private working set, which is what the Task Manager shows.
func (a *app) memory() (m memory, err error) {
	if m.backend, err = privateMB(a.backend); err == nil {
		m.ui, err = privateMB(a.ui)
	}
	return m, err
}

func privateMB(p windows.Handle) (float64, error) {
	// PROCESS_MEMORY_COUNTERS_EX2
	var c struct {
		cb, faults                      uint32
		peak, ws, qpp, qp, qnpp, qnp    uintptr
		pagefile, peakPagefile, private uintptr
		privateWorkingSet, sharedCommit uint64
	}
	c.cb = uint32(unsafe.Sizeof(c))
	if ok, _, err := getMemoryInfo.Call(uintptr(p), uintptr(unsafe.Pointer(&c)), uintptr(c.cb)); ok == 0 {
		return 0, fmt.Errorf("GetProcessMemoryInfo: %w", err)
	}
	return float64(c.privateWorkingSet) / (1 << 20), nil
}

func (a *app) cpu() (backend, ui time.Duration, err error) {
	if backend, err = cpuTime(a.backend); err == nil {
		ui, err = cpuTime(a.ui)
	}
	return backend, ui, err
}

func cpuTime(p windows.Handle) (time.Duration, error) {
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(p, &created, &exited, &kernel, &user); err != nil {
		return 0, err
	}
	ticks := func(f windows.Filetime) int64 { return int64(f.HighDateTime)<<32 | int64(f.LowDateTime) }
	return time.Duration(ticks(kernel)+ticks(user)) * 100, nil
}

// Sizes of native/ui/shell.slint in logical px, with the tabs as icons on the left.
const (
	titleBarHeight = 34
	tabHeight      = 38
	sideBarWidth   = 42
)

func (a *app) scale() float64 {
	dpi, _, _ := getDpiForWindow.Call(uintptr(a.window))
	// The windows are drawn for text of 15 px and shown at 13 unless set otherwise.
	return float64(dpi) / 96 * 13 / 15
}

func (a *app) openTab(i int) {
	const move, down, up = 0x200, 0x201, 0x202
	x := uintptr(sideBarWidth / 2 * a.scale())
	y := uintptr((titleBarHeight + (float64(i)+0.5)*tabHeight) * a.scale())
	for _, m := range [][2]uintptr{{move, 0}, {down, 1}, {up, 0}} {
		postMessage.Call(uintptr(a.window), m[0], m[1], y<<16|x)
	}
}

// tabStrip sums the pixels of the tab buttons, which tell the open tab.
func (a *app) tabStrip() (uint32, error) {
	want, got := filepath.Join(a.shots, "main.want"), filepath.Join(a.shots, "main.png")
	_ = os.Remove(got)
	if err := os.WriteFile(want, nil, 0o644); err != nil {
		return 0, err
	}
	for range 50 {
		time.Sleep(100 * time.Millisecond)
		f, err := os.Open(got)
		if err != nil {
			continue
		}
		img, err := png.Decode(f)
		f.Close()
		if err != nil { // still being written
			continue
		}
		s := a.scale()
		sum := crc32.NewIEEE()
		for y := int(titleBarHeight * s); y < int((titleBarHeight+tabs*tabHeight)*s); y++ {
			// The left edge has the mark of the open tab.
			for x := range int(3 * s) {
				r, g, b, _ := img.At(x, y).RGBA()
				sum.Write([]byte{byte(r >> 8), byte(g >> 8), byte(b >> 8)})
			}
		}
		return sum.Sum32(), nil
	}
	return 0, errors.New("介面沒有交出截圖")
}
