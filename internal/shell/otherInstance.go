package shell

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"

	"github.com/mickey9910326/mogugi/internal/app"
	"golang.org/x/sys/windows"
)

// instanceSide is one mogugi exe as the dialog lists it; Path is "" when unreadable.
type instanceSide struct {
	Version string
	Path    string
}

// needsOtherInstanceDialog reports whether the running mogugi is another exe.
// The same exe falls through to the single-instance lock, which shows its window.
func needsOtherInstanceDialog(running, self instanceSide) bool {
	if running.Path == "" {
		return running.Version != self.Version
	}
	return !strings.EqualFold(filepath.Clean(running.Path), filepath.Clean(self.Path))
}

// exePathOf returns the image path of process pid, or "" when it cannot be read.
func exePathOf(pid int) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, windows.MAX_LONG_PATH)
	n := uint32(len(buf))
	if windows.QueryFullProcessImageName(h, 0, &buf[0], &n) != nil {
		return ""
	}
	return windows.UTF16ToString(buf[:n])
}

// WaitForOtherInstance asks the player to quit a mogugi of another exe and
// returns true once it is gone, or false when they cancel. It never closes it.
func WaitForOtherInstance() bool {
	// Dev instances with their own data dir are meant to run side by side.
	if os.Getenv("MOGUGI_DATA_DIR") != "" {
		return true
	}
	inst, ok := app.FindRunningInstance()
	if !ok {
		return true
	}
	self, _ := os.Executable()
	running := instanceSide{Version: inst.Version, Path: exePathOf(inst.PID)}
	me := instanceSide{Version: app.Version, Path: self}
	if !needsOtherInstanceDialog(running, me) {
		return true
	}
	text := fmt.Sprintf("另一個 mogugi 正在執行，同時開兩個會重複寫入紀錄。\n\n執行中：v%s\n%s\n\n要開啟：v%s\n%s\n\n請從系統匣結束執行中的 mogugi，結束後會自動開啟這個版本。",
		running.Version, running.Path, me.Version, me.Path)
	var gone atomic.Bool
	go func() {
		waitGone(inst.PID)
		gone.Store(true)
		closeDialog()
	}()
	for !gone.Load() {
		if messageBox(text, windows.MB_RETRYCANCEL|windows.MB_ICONINFORMATION) == idCancel && !gone.Load() {
			return false
		}
	}
	return true
}

// waitGone returns once mogugi pid stops answering and its process has exited
// (so its single-instance lock and port are free).
func waitGone(pid int) {
	for {
		inst, ok := app.FindRunningInstance()
		if !ok || inst.PID != pid {
			break
		}
		time.Sleep(time.Second)
	}
	if h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid)); err == nil {
		_, _ = windows.WaitForSingleObject(h, uint32(relaunchWait/time.Millisecond))
		windows.CloseHandle(h)
	}
}
