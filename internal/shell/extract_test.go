package shell

import (
	"bytes"
	"compress/gzip"
	"os"
	"path/filepath"
	"testing"
)

func TestOpensBrowser(t *testing.T) {
	for _, c := range []struct {
		name, prev, next string
		autoOpen, want   bool
	}{
		{"start in web mode", "", "web", true, true},
		{"start without the setting", "", "web", false, false},
		{"switch ignores the setting", "desktop", "web", false, true},
		{"same mode", "web", "web", true, false},
		{"back to desktop", "web", "desktop", true, false},
	} {
		if got := opensBrowser(c.prev, c.next, c.autoOpen); got != c.want {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

func TestSaveBoundsRefusesOtherWindows(t *testing.T) {
	b := windowBounds{Kind: "nope"}
	b.Width, b.Height = 1, 1
	if saveBounds(b) == nil || saveBounds(windowBounds{Kind: "main"}) == nil {
		t.Fatal("saved")
	}
}

func TestWriteUIOnlyWhenItDiffers(t *testing.T) {
	var gz bytes.Buffer
	w := gzip.NewWriter(&gz)
	_, _ = w.Write([]byte("new program"))
	_ = w.Close()
	path := filepath.Join(t.TempDir(), uiName)
	for _, before := range []string{"", "old program", "new pr0gram"} {
		if before != "" {
			if err := os.WriteFile(path, []byte(before), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		if err := writeUI(path, gz.Bytes()); err != nil {
			t.Fatal(err)
		}
		if b, _ := os.ReadFile(path); string(b) != "new program" {
			t.Fatalf("after %q: %q", before, b)
		}
	}
	old, _ := os.Stat(path)
	if err := writeUI(path, gz.Bytes()); err != nil {
		t.Fatal(err)
	}
	if now, _ := os.Stat(path); !os.SameFile(old, now) {
		t.Fatal("the same content was written again")
	}
}
