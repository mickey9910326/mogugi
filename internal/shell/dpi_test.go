package shell

import (
	"testing"

	"golang.org/x/sys/windows"
)

func TestSetDPIAware(t *testing.T) {
	SetDPIAware()
	u32 := windows.NewLazySystemDLL("user32.dll")
	ctx, _, _ := u32.NewProc("GetThreadDpiAwarenessContext").Call()
	if got, _, _ := u32.NewProc("GetAwarenessFromDpiAwarenessContext").Call(ctx); got != 2 {
		t.Fatalf("awareness = %d, want 2 (per monitor)", int32(got))
	}
}
