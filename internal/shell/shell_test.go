package shell

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// TestMain doubles as the UI process the supervisor starts.
func TestMain(m *testing.M) {
	switch os.Getenv("FAKE_UI") {
	case "":
		os.Exit(m.Run())
	case "crash":
		os.Exit(7)
	case "holder": // has the file HOLD open until it is told to quit
		f, err := windows.Open(os.Getenv("HOLD"), windows.O_RDONLY, 0)
		if err != nil {
			os.Exit(8)
		}
		os.Stdout.WriteString("holding\t\n")
		for s := bufio.NewScanner(os.Stdin); s.Scan() && !strings.HasPrefix(s.Text(), "win:quit"); {
		}
		windows.Close(f)
	case "noisy": // fails when what it prints goes nowhere, as the real one does
		for range 50 {
			if _, err := os.Stderr.WriteString("a line\n"); err != nil {
				os.Exit(101)
			}
			time.Sleep(5 * time.Millisecond)
		}
	case "deaf": // does not react to anything
		os.Stdout.WriteString("deaf\t\n")
		time.Sleep(time.Minute)
	case "once": // crashes the first time only
		if _, err := os.Stat(os.Getenv("HOLD")); err != nil {
			_ = os.WriteFile(os.Getenv("HOLD"), nil, 0o600)
			os.Exit(7)
		}
		os.Stdout.WriteString("back\t\n")
	case "echo": // ends with 0 on the first message or when stdin closes
		s := bufio.NewScanner(os.Stdin)
		if s.Scan() {
			os.Stdout.WriteString("got " + strings.ReplaceAll(s.Text(), "\t", " ") + "\nan:event\t[1]\n")
		} else {
			os.Stdout.WriteString("stdin closed")
		}
	}
}

// lockedLog takes the output of the UI and its messages at the same time.
type lockedLog struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *lockedLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedLog) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

func fakeUI(t *testing.T, mode string) (*UI, *lockedLog) {
	t.Setenv("FAKE_UI", mode)
	log := &lockedLog{}
	return &UI{Path: os.Args[0], Log: log, OnEvent: func(name string, data json.RawMessage) {
		_, _ = log.Write([]byte(name + string(data)))
	}}, log
}

func TestSecondInstanceSignalsTheFirst(t *testing.T) {
	dir := t.TempDir()
	first, err := Acquire(dir)
	if err != nil {
		t.Fatal(err)
	}
	shown := make(chan struct{}, 1)
	first.OnShow(func() { shown <- struct{}{} })
	if _, err := Acquire(strings.ToUpper(dir)); !errors.Is(err, ErrRunning) {
		t.Fatalf("second Acquire = %v", err)
	}
	select {
	case <-shown:
	case <-time.After(5 * time.Second):
		t.Fatal("the first instance was not told")
	}
	if _, err := Acquire(t.TempDir()); err != nil {
		t.Fatalf("another data dir: %v", err)
	}
}

func TestUserQuitEndsRun(t *testing.T) {
	ui, log := fakeUI(t, "echo")
	done := make(chan error, 1)
	go func() { done <- ui.Run(context.Background()) }()
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		ui.Show()
		select {
		case err := <-done:
			if err != nil || log.String() != "got win:show-main \nan:event[1]" {
				t.Fatalf("Run = %v, log %q", err, log)
			}
			return
		default:
		}
		if time.Now().After(deadline) {
			t.Fatal("the UI never got the command")
		}
	}
}

func TestBackendQuitClosesTheUI(t *testing.T) {
	ui, log := fakeUI(t, "echo")
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(300*time.Millisecond, cancel)
	if err := ui.Run(ctx); err != nil || log.String() != "stdin closed\n" {
		t.Fatalf("Run = %v, log %q", err, log)
	}
}

// brokenLog takes the text and still fails, like a log that also goes to a
// console that is not there.
type brokenLog struct{ lockedLog }

func (l *brokenLog) Write(p []byte) (int, error) {
	_, _ = l.lockedLog.Write(p)
	return 0, errors.New("no console")
}

func TestAFailingLogKeepsTheUI(t *testing.T) {
	ui, _ := fakeUI(t, "noisy")
	log := &brokenLog{}
	ui.Log = log
	if err := ui.Run(context.Background()); err != nil || strings.Count(log.String(), "a line") != 50 {
		t.Fatalf("Run = %v, log %q", err, log)
	}
}

func TestCrashLoopGivesUp(t *testing.T) {
	ui, log := fakeUI(t, "crash")
	if err := ui.Run(context.Background()); err == nil || strings.Count(log.String(), "UI ended") != maxCrashes {
		t.Fatalf("Run = %v, log %q", err, log)
	}
}

func TestMissingUIFails(t *testing.T) {
	ui := &UI{Path: "no-such-ui.exe", Log: &lockedLog{}}
	if err := ui.Run(context.Background()); err == nil {
		t.Fatal("no error")
	}
}

// running starts ui and waits for the first message of its process.
func running(t *testing.T, ui *UI) (started <-chan string, done <-chan error) {
	t.Helper()
	msgs, end := make(chan string, 10), make(chan error, 1)
	ui.OnEvent = func(name string, _ json.RawMessage) { msgs <- name }
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go func() { end <- ui.Run(ctx) }()
	next(t, msgs)
	return msgs, end
}

func next(t *testing.T, msgs <-chan string) string {
	t.Helper()
	select {
	case m := <-msgs:
		return m
	case <-time.After(10 * time.Second):
		t.Fatal("no message of the UI")
		return ""
	}
}

func ends(t *testing.T, done <-chan error) {
	t.Helper()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Run = %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Run did not end")
	}
}

func TestPauseFreesTheFilesOfTheUI(t *testing.T) {
	file := filepath.Join(t.TempDir(), "names.sqlite")
	if err := os.WriteFile(file, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HOLD", file)
	ui, _ := fakeUI(t, "holder")
	msgs, done := running(t, ui)
	if err := os.Rename(file, file+".old"); err == nil {
		t.Fatal("the fake UI does not hold its file")
	}
	ui.Pause()
	if err := os.Rename(file, file+".old"); err != nil {
		t.Fatalf("after Pause: %v", err)
	}
	if err := os.Rename(file+".old", file); err != nil {
		t.Fatal(err)
	}
	select {
	case <-msgs:
		t.Fatal("a UI started while it was held")
	case err := <-done:
		t.Fatalf("Pause ended Run: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	ui.Resume()
	next(t, msgs)
	ui.Stop()
	ends(t, done)
}

func TestStopEndsADeafUI(t *testing.T) {
	ui, _ := fakeUI(t, "deaf")
	_, done := running(t, ui)
	ui.Stop()
	ends(t, done)
}

func TestStopWithoutAUI(t *testing.T) {
	ui, _ := fakeUI(t, "echo")
	ui.Pause()
	done := make(chan error, 1)
	go func() { done <- ui.Run(context.Background()) }()
	time.Sleep(50 * time.Millisecond)
	ui.Stop()
	ends(t, done)
	if err := ui.Run(context.Background()); err != nil {
		t.Fatalf("Run after Stop = %v", err)
	}
}

func TestACrashedUIComesBack(t *testing.T) {
	t.Setenv("HOLD", filepath.Join(t.TempDir(), "seen"))
	ui, log := fakeUI(t, "once")
	_, done := running(t, ui)
	ends(t, done)
	if strings.Count(log.String(), "UI ended") != 1 {
		t.Fatalf("log %q", log)
	}
}
