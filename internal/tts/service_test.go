package tts

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"sync/atomic"
	"testing"
	"time"
)

type fakeSpeaker struct {
	made   *atomic.Int32
	closed *atomic.Int32
	bad    string
}

func (f fakeSpeaker) make(_ Voice, text, file string) error {
	if text == f.bad {
		return errors.New("no")
	}
	f.made.Add(1)
	return os.WriteFile(file, []byte(text), 0o644)
}
func (f fakeSpeaker) Close() { f.closed.Add(1) }

func testService(t *testing.T, bad string) (*Service, *atomic.Int32, *atomic.Int32) {
	t.Helper()
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "models", "melo"), 0o755); err != nil {
		t.Fatal(err)
	}
	s := New(dir)
	var made, closed atomic.Int32
	s.open = func(string, string) (speaker, error) { return fakeSpeaker{&made, &closed, bad}, nil }
	return s, &made, &closed
}

func idle(t *testing.T, s *Service) {
	t.Helper()
	for range 200 {
		s.mu.Lock()
		working := s.working
		s.mu.Unlock()
		if !working {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("still working")
}

func lines(texts ...string) (out []Line) {
	for _, t := range texts {
		out = append(out, Line{Text: t})
	}
	return out
}

func (c Clips) files() (n int) {
	for _, x := range c.Clips {
		if x.File != "" {
			n++
		}
	}
	return n
}

var melo = Voice{Model: "melo", Rate: 1}

func TestPrepareMakesEachTextOnceAndFreesTheModel(t *testing.T) {
	s, made, closed := testService(t, "bad")
	r := Request{Voice: melo, Who: "overlay", Lines: lines("一", "bad", "二", "")}
	c, err := s.Prepare(r)
	if err != nil || c.Left != 3 || c.files() != 0 || !c.Clips[3].Windows {
		t.Fatal(c, err)
	}
	idle(t, s)
	if made.Load() != 0 {
		t.Fatal("made without being asked")
	}
	_ = s.Generate(Order{Voice: melo, All: true, Again: false})
	idle(t, s)
	if c, _ = s.Prepare(r); c.Left != 0 || c.files() != 2 {
		t.Fatal(c)
	}
	idle(t, s)
	if made.Load() != 2 || closed.Load() == 0 {
		t.Fatal(made.Load(), closed.Load())
	}
	if st := s.Status(); st.Ready != 2 || st.Total != 3 {
		t.Fatal(st)
	}
	r.Pitch = 20
	if c, _ = s.Prepare(r); c.Left != 3 {
		t.Fatal("another voice needs its own files", c)
	}
	idle(t, s)
	if made.Load() != 2 {
		t.Fatal("another voice was made without being asked")
	}
	r.Lines[2].Auto = true
	_, _ = s.Prepare(r)
	idle(t, s)
	if made.Load() != 3 {
		t.Fatal("the automatic text was not made alone", made.Load())
	}
}

func TestGenerateAgainKeepsOtherVoices(t *testing.T) {
	s, made, _ := testService(t, "")
	r := Request{Voice: melo, Who: "overlay", Lines: lines("一")}
	low := Voice{Model: "melo", Rate: 1, Pitch: -10}
	_, _ = s.Prepare(r)
	_ = s.Generate(Order{Voice: melo, All: true, Again: false})
	idle(t, s)
	_ = s.Generate(Order{Voice: low, All: true, Again: false})
	idle(t, s)
	_ = s.Generate(Order{Voice: low, All: true, Again: true})
	idle(t, s)
	if c, _ := s.Prepare(r); made.Load() != 3 || c.files() != 1 {
		t.Fatal(made.Load(), c)
	}
	// A reminder added later waits for the player.
	r.Lines = lines("一", "二")
	_, _ = s.Prepare(r)
	idle(t, s)
	if made.Load() != 3 {
		t.Fatal("made without being asked")
	}
}

func TestGenerateOneLineAtItsOwnSpeed(t *testing.T) {
	s, made, _ := testService(t, "")
	fast := Line{Text: "一", Rate: 1.5}
	r := Request{Voice: melo, Who: "overlay", Lines: append(lines("一", "二"), fast)}
	_, _ = s.Prepare(r)
	_ = s.Generate(Order{Voice: melo, Lines: []Line{fast}})
	idle(t, s)
	if c, _ := s.Prepare(r); made.Load() != 1 || c.Left != 2 || c.Clips[2].File == "" {
		t.Fatal(made.Load(), c)
	}
	r.Lines[2].Rate = 9
	if _, err := s.Prepare(r); err == nil {
		t.Fatal("accepted")
	}
}

func TestALineTheModelCannotReadIsLeftToWindows(t *testing.T) {
	s, made, _ := testService(t, "")
	if err := os.WriteFile(filepath.Join(s.modelDir("melo"), "lexicon.txt"), []byte("hello h\n剩 sh\n两 l\n八 b\n秒 m\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	r := Request{Voice: melo, Who: "overlay", Lines: lines("Hello 剩 2 秒", "Mogu 剩 8 秒", "の 秒", "★ 8 秒", "龍")}
	_, _ = s.Prepare(r)
	_ = s.Generate(Order{Voice: melo, All: true})
	idle(t, s)
	c, _ := s.Prepare(r)
	var left []bool
	for _, x := range c.Clips {
		left = append(left, x.Windows)
	}
	if want := []bool{false, true, true, false, true}; !slices.Equal(left, want) || c.Left != 0 || made.Load() != 2 {
		t.Fatal(left, c)
	}
	if st := s.Status(); st.Total != 2 || st.Ready != 2 || st.Windows != 3 {
		t.Fatal(st)
	}
}

func TestPrepareWaitsInAFightAndWithoutTheModel(t *testing.T) {
	s, made, _ := testService(t, "")
	_, _ = s.Prepare(Request{Voice: melo, Who: "overlay", Lines: lines("一"), Hold: true})
	_ = s.Generate(Order{Voice: melo, All: true, Again: false})
	idle(t, s)
	_, _ = s.Prepare(Request{Voice: Voice{Model: "kokoro", Rate: 1}, Who: "overlay", Lines: lines("一")})
	idle(t, s)
	if made.Load() != 0 {
		t.Fatal("made")
	}
	for _, r := range []Request{{Voice: Voice{Model: "x", Rate: 1}, Who: "overlay"}, {Voice: melo, Who: "x"}, {Voice: Voice{Model: "melo", Rate: 9}, Who: "overlay"}} {
		if _, err := s.Prepare(r); err == nil {
			t.Fatal("accepted", r)
		}
	}
}

type slowSpeaker struct{ fakeSpeaker }

func (f slowSpeaker) make(v Voice, text, file string) error {
	time.Sleep(50 * time.Millisecond)
	return f.fakeSpeaker.make(v, text, file)
}

func TestClearAndLook(t *testing.T) {
	s, made, _ := testService(t, "")
	if err := os.WriteFile(filepath.Join(s.modelDir("melo"), "model.onnx"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	r := Request{Voice: melo, Who: "overlay", Lines: lines("一", "二")}
	_, _ = s.Prepare(r)
	_ = s.Generate(Order{Voice: melo, All: true, Again: false})
	idle(t, s)
	if st := s.Status(); st.Space.Clips != 2 || st.Space.ClipBytes == 0 || st.Models[1].ID != "melo" || st.Models[1].Disk == 0 || st.Models[1].Disk != st.Space.Models {
		t.Fatal(st)
	}
	if err := s.Clear(); err != nil {
		t.Fatal(err)
	}
	c, _ := s.Prepare(Request{Voice: melo, Who: "look", Lines: lines("一")})
	idle(t, s)
	if st := s.Status(); c.Left != 1 || st.Space.Clips != 0 || st.Total != 2 || made.Load() != 2 {
		t.Fatal(c, st)
	}
}

func TestASampleIsNotTheWorkOfTheOverlay(t *testing.T) {
	s, made, closed := testService(t, "")
	s.open = func(string, string) (speaker, error) { return slowSpeaker{fakeSpeaker{made, closed, ""}}, nil }
	_, _ = s.Prepare(Request{Voice: melo, Who: "overlay", Lines: lines("一")})
	_, _ = s.Prepare(Request{Voice: Voice{Model: "melo", Rate: 1, Pitch: 10}, Who: "settings", Lines: lines("試")})
	if st := s.Status(); st.Working || st.Total != 1 {
		t.Fatal(st)
	}
	_ = s.Generate(Order{Voice: melo, All: true, Again: false})
	idle(t, s)
	if st := s.Status(); made.Load() != 2 || st.Ready != 1 {
		t.Fatal(made.Load(), st)
	}
}

func TestDeleteKeepsTheClips(t *testing.T) {
	s, _, _ := testService(t, "")
	r := Request{Voice: melo, Who: "settings", Lines: lines("一")}
	_, _ = s.Prepare(r)
	idle(t, s)
	if err := s.Delete("melo"); err != nil || isDir(s.modelDir("melo")) {
		t.Fatal(err)
	}
	if c, _ := s.Prepare(r); c.files() != 1 {
		t.Fatal(c)
	}
}

func TestClearForgetsTheSample(t *testing.T) {
	s, made, _ := testService(t, "")
	_, _ = s.Prepare(Request{Voice: melo, Who: "overlay", Lines: []Line{{Text: "一", Auto: true}}})
	_, _ = s.Prepare(Request{Voice: melo, Who: "settings", Lines: lines("試")})
	idle(t, s)
	_ = s.Clear()
	s.mu.Lock()
	s.wake()
	s.mu.Unlock()
	idle(t, s)
	if n := made.Load(); n != 3 { // the sample, the name, and the name again
		t.Fatal(n)
	}
}

func TestPruneWhileRunning(t *testing.T) {
	s, _, _ := testService(t, "")
	s.limit = 2
	old := time.Now().Add(-72 * time.Hour)
	_ = os.MkdirAll(s.cacheDir(), 0o755)
	stale, kept := filepath.Join(s.cacheDir(), "stale.wav"), s.file(melo, "一")
	for i, f := range []string{kept, stale} {
		_ = os.WriteFile(f, []byte("123"), 0o644)
		_ = os.Chtimes(f, old, old.Add(time.Duration(i)*time.Hour))
	}
	_, _ = s.Prepare(Request{Voice: melo, Who: "overlay", Lines: []Line{{Text: "一"}, {Text: "二", Auto: true}}})
	idle(t, s)
	if exists(stale) || !exists(kept) || !exists(s.file(melo, "二")) {
		t.Fatal(exists(stale), exists(kept))
	}
	if st, _ := os.Stat(kept); time.Since(st.ModTime()) > time.Hour {
		t.Fatal("a file in use counts as old")
	}
}

// Asked before the model was there, a sentence it cannot read must not be made.
func TestWordsAreLearntOnceDownloaded(t *testing.T) {
	s, made, _ := testService(t, "")
	s.state["melo"].State = "missing"
	_, _ = s.Prepare(Request{Voice: melo, Who: "overlay", Lines: []Line{{Text: "一", Auto: true}, {Text: "Abc", Auto: true}}})
	_ = os.WriteFile(filepath.Join(s.modelDir("melo"), "lexicon.txt"), []byte("一 y i\n"), 0o644)
	s.mu.Lock()
	s.finished("melo")
	s.mu.Unlock()
	idle(t, s)
	if st := s.Status(); made.Load() != 1 || st.Windows != 1 {
		t.Fatal(made.Load(), st)
	}
}

func TestUnpackingIsNotAStall(t *testing.T) {
	old := stallTimeout
	stallTimeout = 30 * time.Millisecond
	defer func() { stallTimeout = old }()
	// Two files of 16 MB, all zeros, take longer than that.
	body, err := base64.StdEncoding.DecodeString("QlpoOTFBWSZTWWJ5CEcEBFJbgMyAQAD1gAAIcADeAARIIACShKnpTQNGh6gzUCpKmmm1MEyaGTX1Z0gCAKoruJAQBjlw0eWKmSyx" +
		"ICAKFOGi4lyiDjBsIk8xIlQcmYDDA/wkenhYsREGogIA/i7kinChIMTyEI4=")
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(body) }))
	defer srv.Close()
	sum := sha256.Sum256(body)
	src := source{URL: srv.URL, Size: int64(len(body)), SHA256: hex.EncodeToString(sum[:])}
	if err := fetch(context.Background(), srv.Client(), src, t.TempDir(), func(int64) {}); err != nil {
		t.Fatal(err)
	}
}

func TestFetchChecksTheSum(t *testing.T) {
	body := []byte("model")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(body) }))
	defer srv.Close()
	sum := sha256.Sum256(body)
	src := source{URL: srv.URL, Size: 5, SHA256: hex.EncodeToString(sum[:]), Name: "a.onnx"}
	dir := filepath.Join(t.TempDir(), "m")
	var got int64
	if err := install(context.Background(), srv.Client(), []source{src}, dir, func(n int64) { got += n }); err != nil || got != 5 {
		t.Fatal(err, got)
	}
	src.SHA256 = "00"
	if err := install(context.Background(), srv.Client(), []source{src}, dir, func(int64) {}); !errors.Is(err, errVerify) {
		t.Fatal(err)
	}
	if !exists(filepath.Join(dir, "a.onnx")) {
		t.Fatal("a failed download took the old model away")
	}
}

func TestRaiseShortens(t *testing.T) {
	x := make([]float32, 1200)
	if n := len(raise(x, 1.2)); n != 1000 {
		t.Fatal(n)
	}
}

// The test binary stands in for mogugi.exe when a service opens its worker.
func TestMain(m *testing.M) {
	if len(os.Args) == 3 && os.Args[1] == WorkerFlag {
		if RunWorker(os.Args[2], os.Stdin, os.Stdout) != nil {
			os.Exit(1)
		}
		return
	}
	os.Exit(m.Run())
}

type localFiles string

func (d localFiles) RoundTrip(r *http.Request) (*http.Response, error) {
	f, err := os.Open(filepath.Join(string(d), filepath.Base(r.URL.Path)))
	if err != nil {
		return nil, err
	}
	return &http.Response{StatusCode: http.StatusOK, Body: f}, nil
}

// From archive to sound, when MOGUGI_VOICE_ARCHIVES names a folder with the downloads.
func TestRealModels(t *testing.T) {
	archives := os.Getenv("MOGUGI_VOICE_ARCHIVES")
	if archives == "" {
		t.Skip("no archives")
	}
	for id := range models {
		t.Run(id, func(t *testing.T) {
			t.Parallel()
			s := New(filepath.Join(t.TempDir(), "語音"))
			s.client.Transport = localFiles(archives)
			if err := s.Download(id); err != nil {
				t.Fatal(err)
			}
			r := Request{Voice: Voice{Model: id, Sid: 0, Pitch: -10, Rate: 1.2}, Who: "overlay", Lines: lines("戰場的序曲剩 30 秒", "安全屋 10 秒")}
			var c Clips
			_, _ = s.Prepare(r)
			if err := s.Generate(Order{Voice: r.Voice, All: true, Again: false}); err != nil {
				t.Fatal(err)
			}
			for end := time.Now().Add(90 * time.Second); c.files() < 2 && time.Now().Before(end); time.Sleep(200 * time.Millisecond) {
				c, _ = s.Prepare(r)
				for _, m := range s.Status().Models {
					if m.Error != "" {
						t.Fatal(m.Error)
					}
				}
			}
			if c.files() != 2 {
				t.Fatalf("%+v", s.Status())
			}
			idle(t, s)
			if err := s.Delete(id); err != nil {
				t.Fatal(err)
			}
			for _, f := range c.Clips {
				st, _ := os.Stat(f.File)
				t.Log(st.Size())
			}
		})
	}
}
