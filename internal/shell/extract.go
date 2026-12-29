package shell

import (
	"bytes"
	"compress/gzip"
	"embed"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
)

// The UI program travels inside this one, so a release stays one exe and the
// updater of every older version can install it. build.ps1 puts it here.
//
//go:embed all:ui
var embedded embed.FS

const (
	uiName     = "mogugi-ui.exe"
	embeddedUI = "ui/" + uiName + ".gz"
)

// UIPath returns the UI program beside this exe, written there first when it
// is missing or of another version. MOGUGI_UI names another one for development.
func UIPath() (string, error) {
	if p := os.Getenv("MOGUGI_UI"); p != "" {
		return p, nil
	}
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	path := filepath.Join(filepath.Dir(exe), uiName)
	gz, err := embedded.ReadFile(embeddedUI)
	if err != nil {
		return path, nil // a dev build with the UI beside it
	}
	return path, writeUI(path, gz)
}

// writeUI unpacks gz to path unless that file already has its content.
func writeUI(path string, gz []byte) error {
	// A gzip file ends with the checksum and the size of its content.
	tail := gz[len(gz)-8:]
	sum, size := binary.LittleEndian.Uint32(tail), binary.LittleEndian.Uint32(tail[4:])
	if sameFile(path, sum, size) {
		return nil
	}
	tmp := path + ".tmp"
	if err := unpack(tmp, gz); err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("write %s: %w", uiName, err)
	}
	// The UI of the version before may still be closing.
	if err := renameRetryWith(tmp, path, noop, exeRetryDelays); err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("write %s: %w", uiName, err)
	}
	return nil
}

func sameFile(path string, sum, size uint32) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if st, err := f.Stat(); err != nil || st.Size() != int64(size) {
		return false
	}
	h := crc32.NewIEEE()
	_, err = io.Copy(h, f)
	return err == nil && h.Sum32() == sum
}

func unpack(path string, gz []byte) error {
	r, err := gzip.NewReader(bytes.NewReader(gz))
	if err != nil {
		return err
	}
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, r); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}
