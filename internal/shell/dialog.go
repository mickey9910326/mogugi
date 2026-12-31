package shell

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	dialogTitle = "mogugi"
	idCancel    = 2
	wmClose     = 0x0010
)

var (
	dlgUser32      = windows.NewLazySystemDLL("user32.dll")
	dlgFindWindow  = dlgUser32.NewProc("FindWindowW")
	dlgPostMessage = dlgUser32.NewProc("PostMessageW")
)

func messageBox(msg string, flags uint32) int32 {
	text, err := windows.UTF16PtrFromString(msg)
	if err != nil {
		return 0
	}
	title, _ := windows.UTF16PtrFromString(dialogTitle)
	r, _ := windows.MessageBox(0, text, title, flags|windows.MB_SETFOREGROUND)
	return r
}

// Dialog shows an error the user has to see before the program ends.
func Dialog(msg string) { messageBox(msg, windows.MB_OK|windows.MB_ICONERROR) }

// closeDialog closes the message box of this process as if it was cancelled.
func closeDialog() {
	class, _ := windows.UTF16PtrFromString("#32770")
	title, _ := windows.UTF16PtrFromString(dialogTitle)
	h, _, _ := dlgFindWindow.Call(uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(title)))
	if h != 0 && windowProcessID(h) == windows.GetCurrentProcessId() {
		dlgPostMessage.Call(h, wmClose, 0, 0)
	}
}
