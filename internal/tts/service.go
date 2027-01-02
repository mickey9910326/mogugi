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

// Line is a text to speak.
type Line struct {
	Text string `json:"text"`
	// Rate replaces that of the voice; 0 keeps it.
	Rate float64 `json:"rate"`
	// Auto is made without the player asking, as for a new party.
	Auto bool `json:"auto"`
}

// Request is every line one caller needs; the next request of it replaces this one.
type Request struct {
	Voice
	Who   string `json:"who"`
	Lines []Line `json:"lines"`
	// Hold keeps the computer free, as in a fight: nothing new is made.
	Hold bool `json:"hold"`
}

// Clip is the file of a line, empty while there is none.
type Clip struct {
	File string `json:"file"`
	// Windows has to speak it: the model cannot read a word of it.
	Windows bool `json:"windows,omitempty"`
}

// Clips has one entry for each line, in order. Left counts the files still to make.
type Clips struct {
	Clips []Clip `json:"clips"`
	Left  int    `json:"left"`
	// Ready is whether the model is there to make them.
	Ready bool `json:"ready"`
}

type ModelStatus struct {
	ID string `json:"id"`
	// State is missing, downloading, unpacking or ready.
	State string `json:"state"`
	Got   int64  `json:"got"`
	Size  int64  `json:"size"`
	// Disk is what it takes once unpacked.
	Disk  int64  `json:"disk"`
	Error string `json:"error,omitempty"`
}

type Status struct {
	Models []ModelStatus `json:"models"`
	// Ready of Total files of the overlay exist. Windows counts the lines left to it.
	Ready   int `json:"ready"`
	Total   int `json:"total"`
	Windows int `json:"windows"`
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
	maxLines = 500
	maxRunes = 200
	// Texts nobody asks for any more stay until the folder is larger than this.
	cacheLimit = 200 << 20
	// A file in use is marked as used at most this often.
	usedEvery = 24 * time.Hour
)

// speaker makes one file at a time; closing it frees the model.
type speaker interface {
	make(v Voice, text, file string) error
	Close()
}

// wanted is a request with the file of each line; empty is left to Windows.
type wanted struct {
	Request
	files []string
}

type Service struct {
	dir    string
	limit  int64
	client *http.Client
	open   func(dir, model string) (speaker, error)

	mu    sync.Mutex
	state map[string]*ModelStatus
	want  map[string]wanted
	// known tells by model whether it can read a word.
	known   map[string]map[string]bool
	failed  map[string]bool
	working bool
	busy    string
	// asked are the files of the overlay the player has asked for.
	asked map[string]bool
	// sample: the file being made is one the player tries, not one of the overlay.
	sample  bool
	current speaker
	lastErr string
	// Only one download runs, as all need the same library.
	installing sync.Mutex
}

func New(dir string) *Service {
	s := &Service{dir: dir, limit: cacheLimit, client: &http.Client{}, open: openWorker, state: map[string]*ModelStatus{}, want: map[string]wanted{}, known: map[string]map[string]bool{}, asked: map[string]bool{}, failed: map[string]bool{}}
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

// used is exists, and keeps the file from being pruned as an old one.
func used(p string) bool {
	st, err := os.Stat(p)
	if err != nil {
		return false
	}
	if now := time.Now(); now.Sub(st.ModTime()) > usedEvery {
		_ = os.Chtimes(p, now, now)
	}
	return true
}

// prune drops the files unused for longest once the folder is too large, but
// none of the lines at hand.
func (s *Service) prune() {
	keep := map[string]bool{}
	for _, r := range s.want {
		for _, f := range r.files {
			keep[f] = true
		}
	}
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
		if total <= s.limit {
			return
		}
		if keep[c.path] {
			continue
		}
		if os.Remove(c.path) == nil {
			total -= c.size
		}
	}
}

// Prepare names the files that exist and has the missing ones made.
func (s *Service) Prepare(r Request) (Clips, error) {
	if !r.valid() || (r.Who != "overlay" && r.Who != "settings" && r.Who != "look") || !goodLines(r.Voice, r.Lines) {
		return Clips{}, fmt.Errorf("bad request")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	w := wanted{r, s.files(r.Voice, r.Lines)}
	out := Clips{Clips: make([]Clip, len(r.Lines))}
	for i, f := range w.files {
		switch {
		case f == "":
			out.Clips[i].Windows = true
		case used(f):
			out.Clips[i].File = f
		case !s.failed[f]:
			out.Left++
		}
	}
	out.Ready = s.state[r.Model].State == "ready"
	// Only asks what there is.
	if r.Who == "look" {
		return out, nil
	}
	s.want[r.Who] = w
	s.wake()
	return out, nil
}

func (l Line) in(v Voice) Voice {
	if l.Rate != 0 {
		v.Rate = l.Rate
	}
	return v
}

func goodLines(v Voice, lines []Line) bool {
	for _, l := range lines {
		if !l.in(v).valid() {
			return false
		}
	}
	return len(lines) <= maxLines
}

func (s *Service) files(v Voice, lines []Line) []string {
	s.learn(v.Model, lines)
	out := make([]string, len(lines))
	for i, l := range lines {
		if strings.TrimSpace(l.Text) != "" && len([]rune(l.Text)) <= maxRunes && s.reads(v.Model, l.Text) {
			out[i] = s.file(l.in(v), l.Text)
		}
	}
	return out
}

// next is a missing file that can be made now. The settings page waits for its sample, so it goes first.
func (s *Service) next() (v Voice, text, file string, sample, ok bool) {
	for _, who := range []string{"settings", "overlay"} {
		r := s.want[who]
		if r.Hold || r.Model == "" || s.state[r.Model].State != "ready" {
			continue
		}
		for i, l := range r.Lines {
			f := r.files[i]
			if f == "" || (who == "overlay" && !l.Auto && !s.asked[f]) || s.failed[f] || exists(f) {
				continue
			}
			return l.in(r.Voice), l.Text, f, who == "settings", true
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
					for _, f := range r.files {
						s.failed[f] = true
					}
				}
			}
			s.working, s.busy, s.current = false, "", nil
			s.prune()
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
		delete(s.asked, file)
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
	clear(s.asked)
	// Else the sentence tried last would be made again by itself.
	delete(s.want, "settings")
	return os.RemoveAll(s.cacheDir())
}

func (s *Service) Status() Status {
	sp := s.space()
	disk := map[string]int64{}
	for id := range models {
		_, disk[id] = folder(s.modelDir(id))
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	st := Status{Working: s.working && !s.sample, Error: s.lastErr, Space: sp}
	for _, id := range []string{"kokoro", "melo", "matcha"} {
		m := *s.state[id]
		m.Disk = disk[id]
		st.Models = append(st.Models, m)
	}
	r := s.want["overlay"]
	st.Held = r.Hold
	for _, f := range r.files {
		if f == "" {
			st.Windows++
			continue
		}
		st.Total++
		if exists(f) {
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
		s.finished(id)
	}()
	return nil
}

// finished takes a downloaded model into use.
func (s *Service) finished(id string) {
	s.state[id].State, s.lastErr = "ready", ""
	clear(s.failed)
	delete(s.known, id)
	// Until now nobody knew which words the model reads.
	for who, r := range s.want {
		if r.Model == id {
			r.files = s.files(r.Voice, r.Lines)
			s.want[who] = r
		}
	}
	s.wake()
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
	delete(s.known, id)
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

// Order is what the player has generated: these lines, and with All every line of the overlay.
type Order struct {
	Voice
	Lines []Line `json:"lines"`
	All   bool   `json:"all"`
	// Again makes the files that exist anew.
	Again bool `json:"again"`
}

// Generate makes the files of the overlay in this voice.
func (s *Service) Generate(o Order) error {
	if !o.valid() || !goodLines(o.Voice, o.Lines) {
		return fmt.Errorf("bad request")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.want["overlay"]
	r.Voice = o.Voice
	r.files = s.files(o.Voice, r.Lines)
	s.want["overlay"] = r
	clear(s.failed)
	s.lastErr = ""
	list := s.files(o.Voice, o.Lines)
	if o.All {
		list = append(list, r.files...)
	}
	for _, f := range list {
		if f == "" {
			continue
		}
		if o.Again {
			if err := os.Remove(f); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
		s.asked[f] = true
	}
	s.wake()
	return nil
}
