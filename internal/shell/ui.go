package shell

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"sync"
	"time"
)

const (
	// A UI that keeps crashing is given up after this many within the window.
	maxCrashes  = 3
	crashWindow = time.Minute
	quitTimeout = 3 * time.Second
)

// UI supervises the UI process. Its stdin carries one command per line and
// tells it by closing that the backend is gone; exit code 0 means the user
// quit, anything else is a crash.
type UI struct {
	Path string
	Args []string
	Log  io.Writer

	mu    sync.Mutex
	stdin io.WriteCloser
}

// Show brings the main window to the front.
func (u *UI) Show() { u.send("show") }

func (u *UI) send(cmd string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.stdin != nil {
		_, _ = io.WriteString(u.stdin, cmd+"\n")
	}
}

// Run keeps the UI running until the user quits it (nil), ctx ends (nil) or
// it crashes too often.
func (u *UI) Run(ctx context.Context) error {
	var crashes []time.Time
	for {
		err := u.once(ctx)
		if err == nil || ctx.Err() != nil {
			return nil
		}
		var exit *exec.ExitError
		if !errors.As(err, &exit) {
			return fmt.Errorf("start the UI: %w", err)
		}
		now := time.Now()
		fmt.Fprintf(u.Log, "UI ended: %v\n", err)
		crashes = append(crashes, now)
		for now.Sub(crashes[0]) > crashWindow {
			crashes = crashes[1:]
		}
		if len(crashes) >= maxCrashes {
			return fmt.Errorf("the UI crashed %d times: %w", len(crashes), err)
		}
	}
}

func (u *UI) once(ctx context.Context) error {
	cmd := exec.CommandContext(ctx, u.Path, u.Args...)
	cmd.Stdout, cmd.Stderr = u.Log, u.Log
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	// Closing stdin asks the UI to leave; it is killed only if it does not.
	cmd.Cancel = in.Close
	cmd.WaitDelay = quitTimeout
	if err := cmd.Start(); err != nil {
		return err
	}
	u.mu.Lock()
	u.stdin = in
	u.mu.Unlock()
	err = cmd.Wait()
	u.mu.Lock()
	u.stdin = nil
	u.mu.Unlock()
	return err
}
