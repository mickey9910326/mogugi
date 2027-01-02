// Package tts makes the spoken reminders of the overlay ahead of time, with a
// voice model the player downloads, so that a fight only plays .wav files.
package tts

import (
	"archive/tar"
	"compress/bzip2"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const releases = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"

type source struct {
	URL    string
	SHA256 string
	Size   int64
	// Name keeps a single file; empty unpacks a .tar.bz2 without its top folder.
	Name string
	// Only, when set, is the folder of the archive that is kept.
	Only string
}

// The library that runs the models; its structs are copied in worker_windows.go.
var runtimeSources = []source{{
	URL:    releases + "v2.0.4/sherpa-onnx-v2.0.4-win-x64-shared-MT-Release-lib.tar.bz2",
	SHA256: "895a0160132486804490370626028fc97eac9c2fa3fcf6284b838ebbe4d15050",
	Size:   8720908,
	Only:   "lib/",
}}

// Models by id, with the sums of what was tested.
var models = map[string][]source{
	"kokoro": {{
		URL:    releases + "tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2",
		SHA256: "6ea79a9e7384721688b715d0fd4075a057559ca98e82b17760ead993918c777c",
		Size:   147082503,
	}},
	"melo": {{
		URL:    releases + "tts-models/vits-melo-tts-zh_en.tar.bz2",
		SHA256: "826530766943389dad1512371db97997f51676922039268178105d79b5db8217",
		Size:   167218472,
	}},
	"matcha": {{
		URL:    releases + "tts-models/matcha-icefall-zh-en.tar.bz2",
		SHA256: "271b804af570400d3bcdcb53bf6e53cc9f75180ee763b9f13eb5eaf2b0d086ef",
		Size:   79033838,
	}, {
		URL:    releases + "vocoder-models/vocos-16khz-univ.onnx",
		SHA256: "b599142a1fb8ff03de3e84ac35ff537c619e56f4267a6fe894851a42844acf9e",
		Size:   53882848,
		Name:   "vocos.onnx",
	}},
}

func sizeOf(list []source) (n int64) {
	for _, s := range list {
		n += s.Size
	}
	return n
}

var errVerify = errors.New("下載的檔案不完整，請再試一次")

var stallTimeout = time.Minute

// install downloads and unpacks the sources beside dir, then moves them there.
func install(ctx context.Context, client *http.Client, list []source, dir string, got func(int64)) error {
	tmp := dir + ".part"
	if err := os.RemoveAll(tmp); err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		return err
	}
	for _, s := range list {
		if err := fetch(ctx, client, s, tmp, got); err != nil {
			return err
		}
	}
	if err := os.RemoveAll(dir); err != nil {
		return err
	}
	return os.Rename(tmp, dir)
}

func fetch(ctx context.Context, client *http.Client, s source, dir string, got func(int64)) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stall := time.AfterFunc(stallTimeout, cancel)
	defer stall.Stop()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.URL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "mogugi")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("http %d", resp.StatusCode)
	}
	name := s.Name
	if name == "" {
		name = "download.tmp"
	}
	file := filepath.Join(dir, name)
	out, err := os.Create(file)
	if err != nil {
		return err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(out, h, counter(func(n int64) { stall.Reset(stallTimeout); got(n) })), io.LimitReader(resp.Body, s.Size+1))
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if n != s.Size || hex.EncodeToString(h.Sum(nil)) != s.SHA256 {
		return errVerify
	}
	if s.Name != "" {
		return nil
	}
	// Unpacking gets no more bytes, and a slow computer takes minutes.
	stall.Stop()
	if err := unpack(ctx, file, dir, s.Only); err != nil {
		return err
	}
	return os.Remove(file)
}

type counter func(int64)

func (c counter) Write(p []byte) (int, error) {
	c(int64(len(p)))
	return len(p), nil
}

func unpack(ctx context.Context, file, dir, only string) error {
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	r := tar.NewReader(bzip2.NewReader(f))
	for ctx.Err() == nil {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		_, name, _ := strings.Cut(strings.TrimPrefix(h.Name, "./"), "/")
		name, ok := strings.CutPrefix(name, only)
		// The library no longer reads these folders.
		unused := strings.HasPrefix(name, "espeak-ng-data/") || strings.HasPrefix(name, "dict/") || strings.HasSuffix(name, ".lib")
		if h.Typeflag != tar.TypeReg || !ok || name == "" || unused {
			continue
		}
		if !filepath.IsLocal(name) {
			return errVerify
		}
		to := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		out, err := os.Create(to)
		if err != nil {
			return err
		}
		_, err = io.Copy(out, r)
		if cerr := out.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			return err
		}
	}
	return ctx.Err()
}
