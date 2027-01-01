package tts

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Voice is how a text is spoken; Pitch is in percent above the model's own.
type Voice struct {
	Model string  `json:"model"`
	Sid   int     `json:"sid"`
	Pitch int     `json:"pitch"`
	Rate  float64 `json:"rate"`
}

func (v Voice) valid() bool {
	_, ok := models[v.Model]
	return ok && v.Sid >= 0 && v.Sid < 1000 && v.Pitch >= -30 && v.Pitch <= 60 && v.Rate >= 0.5 && v.Rate <= 2
}

// Request is every text one caller needs; the next request of it replaces this one.
type Request struct {
	Voice
	Who   string   `json:"who"`
	Texts []string `json:"texts"`
	// Auto are those of Texts made without the player asking, as for a new party.
	Auto []string `json:"auto"`
	// Hold keeps the computer free, as in a fight: nothing new is made.
	Hold bool `json:"hold"`
}

// Clips are the files that exist, by text. Left counts the texts still to make.
type Clips struct {
	Clips map[string]string `json:"clips"`
	Left  int               `json:"left"`
	// Ready is whether the model is there to make them.
	Ready bool `json:"ready"`
}

type ModelStatus struct {
	ID string `json:"id"`
	// State is missing, downloading, unpacking or ready.
	State string `json:"state"`
	Got   int64  `json:"got"`
	Size  int64  `json:"size"`
	Error string `json:"error,omitempty"`
}

type Status struct {
	Models []ModelStatus `json:"models"`
	// Ready of Total texts of the overlay exist.
	Ready int `json:"ready"`
	Total int `json:"total"`
	// Working is whether one of them is being made.
	Working bool   `json:"working"`
	Held    bool   `json:"held"`
	Error   string `json:"error,omitempty"`
	Space   Space  `json:"space"`
}

// Space is what the voices take on disk, in bytes.
type Space struct {
	Clips     int   `json:"clips"`
	ClipBytes int64 `json:"clipBytes"`
	Models    int64 `json:"models"`
	Runtime   int64 `json:"runtime"`
}

const (
	maxTexts = 500
	maxRunes = 200
	// Texts nobody asks for any more stay until the folder is larger than this.
	cacheLimit = 200 << 20
)

// speaker makes one file at a time; closing it frees the model.
type speaker interface {
	make(v Voice, text, file string) error
	Close()
}

type Service struct {
	dir    string
	client *http.Client
	open   func(dir, model string) (speaker, error)

	mu      sync.Mutex
	state   map[string]*ModelStatus
	want    map[string]Request
	failed  map[string]bool
	working bool
	busy    string
	// run is the voice the sentences of the overlay are being made in for the player; nil when done.
	run *Voice
	// sample: the file being made is one the player tries, not one of the overlay.
	sample  bool
	current speaker
	lastErr string
	// Only one download runs, as all need the same library.
	installing sync.Mutex
}

func New(dir string) *Service {
	s := &Service{dir: dir, client: &http.Client{}, open: openWorker, state: map[string]*ModelStatus{}, want: map[string]Request{}, failed: map[string]bool{}}
	for id, src := range models {
		m := &ModelStatus{ID: id, State: "missing", Size: sizeOf(src)}
		if isDir(s.modelDir(id)) {
			m.State = "ready"
		}
		s.state[id] = m
	}
	s.prune()
	return s
}

func isDir(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func (s *Service) modelDir(id string) string { return filepath.Join(s.dir, "models", id) }
func (s *Service) runtimeDir() string        { return filepath.Join(s.dir, "runtime") }
func (s *Service) cacheDir() string          { return filepath.Join(s.dir, "cache") }

func (s *Service) file(v Voice, text string) string {
	sum := sha256.Sum256(fmt.Appendf(nil, "2|%s|%d|%d|%.2f|%s", v.Model, v.Sid, v.Pitch, v.Rate, text))
	return filepath.Join(s.cacheDir(), hex.EncodeToString(sum[:12])+".wav")
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

// prune drops the files unused for longest once the folder is too large.
func (s *Service) prune() {
	entries, _ := os.ReadDir(s.cacheDir())
	type clip struct {
		path string
		size int64
		at   time.Time
	}
	var list []clip
	var total int64
	for _, e := range entries {
		if i, err := e.Info(); err == nil && strings.HasSuffix(e.Name(), ".wav") {
			list = append(list, clip{filepath.Join(s.cacheDir(), e.Name()), i.Size(), i.ModTime()})
			total += i.Size()
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].at.Before(list[j].at) })
	for _, c := range list {
		if total <= cacheLimit {
			return
		}
		if os.Remove(c.path) == nil {
			total -= c.size
		}
	}
}

// Prepare names the files that exist and has the missing ones made.
func (s *Service) Prepare(r Request) (Clips, error) {
	if !r.valid() || (r.Who != "overlay" && r.Who != "settings" && r.Who != "look") || len(r.Texts) > maxTexts {
		return Clips{}, fmt.Errorf("bad request")
	}
	out := Clips{Clips: map[string]string{}}
	s.mu.Lock()
	defer s.mu.Unlock()
	kept := r.Texts[:0:0]
	for _, t := range r.Texts {
		if strings.TrimSpace(t) == "" || len([]rune(t)) > maxRunes {
			continue
		}
		kept = append(kept, t)
		f := s.file(r.Voice, t)
		if exists(f) {
			out.Clips[t] = f
		} else if !s.failed[f] {
			out.Left++
		}
	}
	r.Texts = kept
	out.Ready = s.state[r.Model].State == "ready"
	// Only asks what there is.
	if r.Who == "look" {
		return out, nil
	}
	s.want[r.Who] = r
	s.wake()
	return out, nil
}

// next is a missing file that can be made now. The settings page waits for its sample, so it goes first.
func (s *Service) next() (v Voice, text, file string, sample, ok bool) {
	for _, who := range []string{"settings", "overlay"} {
		r := s.want[who]
		if r.Hold || r.Model == "" || s.state[r.Model].State != "ready" {
			continue
		}
		list := r.Texts
		asked := s.run != nil && *s.run == r.Voice
		if who == "overlay" && !asked {
			list = r.Auto
		}
		for _, t := range list {
			if f := s.file(r.Voice, t); !s.failed[f] && !exists(f) {
				return r.Voice, t, f, who == "settings", true
			}
		}
		if who == "overlay" && asked {
			s.run = nil
		}
	}
	return Voice{}, "", "", false, false
}

func (s *Service) wake() {
	if s.working {
		return
	}
	if _, _, _, sample, ok := s.next(); ok {
		s.sample = sample
		s.working = true
		go s.work()
	}
}

// work makes files until none is missing, then lets go of the model.
func (s *Service) work() {
	var sp speaker
	model := ""
	shut := func() {
		if sp != nil {
			sp.Close()
			sp = nil
		}
	}
	errs := 0
	for {
		s.mu.Lock()
		v, text, file, sample, ok := s.next()
		if !ok || errs >= 3 {
			if errs >= 3 {
				// The same would happen again at once; a new start of mogugi tries again.
				for _, r := range s.want {
					for _, t := range r.Texts {
						s.failed[s.file(r.Voice, t)] = true
					}
				}
			}
			s.working, s.busy, s.current = false, "", nil
			s.mu.Unlock()
			shut()
			return
		}
		s.busy, s.sample = v.Model, sample
		s.mu.Unlock()

		var err error
		if sp == nil || model != v.Model {
			shut()
			if sp, err = s.open(s.dir, v.Model); err != nil {
				sp = nil
			}
			model = v.Model
			s.mu.Lock()
			s.current = sp
			s.mu.Unlock()
		}
		if err == nil {
			if err = os.MkdirAll(s.cacheDir(), 0o755); err == nil {
				err = sp.make(v, text, file)
			}
		}
		s.mu.Lock()
		if err == nil {
			errs, s.lastErr = 0, ""
		} else if s.state[v.Model].State == "ready" {
			errs++
			s.failed[file] = true
			s.lastErr = err.Error()
		}
		s.mu.Unlock()
		if err != nil {
			shut()
		}
	}
}

func folder(dir string) (files int, size int64) {
	_ = filepath.WalkDir(dir, func(_ string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if i, err := d.Info(); err == nil {
				files++
				size += i.Size()
			}
		}
		return nil
	})
	return files, size
}

func (s *Service) space() (sp Space) {
	sp.Clips, sp.ClipBytes = folder(s.cacheDir())
	_, sp.Models = folder(filepath.Join(s.dir, "models"))
	_, sp.Runtime = folder(s.runtimeDir())
	return sp
}

// Clear drops every file made; the player generates them again.
func (s *Service) Clear() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.run = nil
	return os.RemoveAll(s.cacheDir())
}

func (s *Service) Status() Status {
	sp := s.space()
	s.mu.Lock()
	defer s.mu.Unlock()
	st := Status{Working: s.working && !s.sample, Error: s.lastErr, Space: sp}
	for _, id := range []string{"kokoro", "melo", "matcha"} {
		st.Models = append(st.Models, *s.state[id])
	}
	r := s.want["overlay"]
	st.Total, st.Held = len(r.Texts), r.Hold
	for _, t := range r.Texts {
		if exists(s.file(r.Voice, t)) {
			st.Ready++
		}
	}
	return st
}

// Download fetches a model in the background; Status tells how far it is.
func (s *Service) Download(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	m := s.state[id]
	if m == nil {
		return fmt.Errorf("unknown model")
	}
	if m.State != "missing" {
		return nil
	}
	*m = ModelStatus{ID: id, State: "downloading", Size: sizeOf(models[id])}
	go func() {
		err := s.download(id, m)
		s.mu.Lock()
		defer s.mu.Unlock()
		if err != nil {
			m.State, m.Error = "missing", err.Error()
			return
		}
		m.State, s.lastErr = "ready", ""
		clear(s.failed)
		s.wake()
	}()
	return nil
}

func (s *Service) download(id string, m *ModelStatus) error {
	s.installing.Lock()
	defer s.installing.Unlock()
	ctx := context.Background()
	got := func(n int64) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if m.Got = min(m.Got+n, m.Size); m.Got == m.Size {
			m.State = "unpacking"
		}
	}
	if !isDir(s.runtimeDir()) {
		if err := install(ctx, s.client, runtimeSources, s.runtimeDir(), func(int64) {}); err != nil {
			return err
		}
	}
	return install(ctx, s.client, models[id], s.modelDir(id), got)
}

// Delete removes a model; the files made with it stay.
func (s *Service) Delete(id string) error {
	s.mu.Lock()
	m := s.state[id]
	if m == nil || m.State != "ready" {
		s.mu.Unlock()
		return nil
	}
	m.State = "missing"
	if s.busy == id && s.current != nil {
		s.current.Close()
	}
	s.mu.Unlock()
	var err error
	// The worker takes a moment to let go of the files.
	for range 20 {
		if err = os.RemoveAll(s.modelDir(id)); err == nil {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return err
}

// Generate makes the missing sentences of the overlay in this voice; again makes all of them anew.
func (s *Service) Generate(v Voice, again bool) error {
	if !v.valid() {
		return fmt.Errorf("bad request")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.want["overlay"]
	r.Voice = v
	s.want["overlay"] = r
	clear(s.failed)
	s.lastErr = ""
	if again {
		for _, t := range r.Texts {
			if err := os.Remove(s.file(v, t)); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
	}
	s.run = &v
	s.wake()
	return nil
}
