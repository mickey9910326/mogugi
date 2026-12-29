package shell

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

// TestMain doubles as the UI process the supervisor starts.
func TestMain(m *testing.M) {
	switch os.Getenv("FAKE_UI") {
	case "":
		os.Exit(m.Run())
	case "crash":
		os.Exit(7)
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
