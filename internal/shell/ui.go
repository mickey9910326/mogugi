package shell

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/windows"
)

const (
	// A UI that keeps crashing is given up after this many within the window.
	maxCrashes  = 3
	crashWindow = time.Minute
	quitTimeout = 3 * time.Second
	// A virus scanner may hold a fresh UI program for some seconds.
	startRetries = 10
	startWait    = 500 * time.Millisecond
)

// UI supervises the UI process. Messages are lines of a name, a tab and JSON
// on its stdin and stdout. A closed stdin tells it that the backend is gone;
// exit code 0 means the user quit, anything else is a crash.
type UI struct {
	Path string
	// Args is asked for at every start, so a restart gets the current state.
	Args func() []string
	Log  io.Writer
	// OnStart runs after each start, OnEvent for each message, one at a time.
	OnStart func()
	OnEvent func(name string, data json.RawMessage)

	mu    sync.Mutex
	stdin io.WriteCloser
	// ended closes when the present process is gone, kill ends it by force.
	ended chan struct{}
	kill  context.CancelFunc
	// held is open while no process may start.
	held chan struct{}
	stop context.CancelFunc
	done bool
}

// errHeld is what once returns when Pause came before the start.
var errHeld = errors.New("held")

// Show brings the main window to the front.
func (u *UI) Show() { u.Send("win:show-main", nil) }

// Pause has the UI save and leave, and returns once its process is gone and
// with it every file it had open. Run starts no other until Resume.
// Not for OnEvent, which the UI has to get through before it can end.
func (u *UI) Pause() {
	u.mu.Lock()
	if u.held == nil {
		u.held = make(chan struct{})
	}
	ended, kill := u.ended, u.kill
	u.mu.Unlock()
	if ended == nil {
		return
	}
	u.Send("win:quit", nil)
	select {
	case <-ended:
	case <-time.After(quitTimeout):
		kill()
		<-ended
	}
}

// Resume lets Run start the UI again.
func (u *UI) Resume() {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.held != nil {
		close(u.held)
		u.held = nil
	}
}

// Stop ends the UI and Run for good, also when no UI is running.
func (u *UI) Stop() {
	u.Pause()
	u.mu.Lock()
	defer u.mu.Unlock()
	u.done = true
	if u.stop != nil {
		u.stop()
	}
}

// mayStart waits while the UI is held; false means that Run is over.
func (u *UI) mayStart(ctx context.Context) bool {
	for {
		u.mu.Lock()
		held, done := u.held, u.done
		u.mu.Unlock()
		if done || ctx.Err() != nil {
			return false
		}
		if held == nil {
			return true
		}
		select {
		case <-held:
		case <-ctx.Done():
		}
	}
}

func (u *UI) isHeld() bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.held != nil
}

// Send passes one message on; without a running UI it is dropped.
func (u *UI) Send(name string, data any) {
	line := []byte(name + "\t")
	if data != nil {
		b, err := json.Marshal(data)
		if err != nil {
			fmt.Fprintf(u.Log, "send %s: %v\n", name, err)
			return
		}
		line = append(line, b...)
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.stdin != nil {
		_, _ = u.stdin.Write(append(line, '\n'))
	}
}

// Run keeps the UI running until the user quits it (nil), Stop or the end of
// ctx (nil), or until it crashes too often.
func (u *UI) Run(ctx context.Context) error {
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	u.mu.Lock()
	u.stop = stop
	u.mu.Unlock()
	var crashes []time.Time
	for {
		if !u.mayStart(ctx) {
			return nil
		}
		err := u.once(ctx)
		if ctx.Err() != nil {
			return nil
		}
		if u.isHeld() || errors.Is(err, errHeld) {
			continue // it left because of Pause, however it ended
		}
		if err == nil {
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

// keepWriting hides the errors of a log: the first one would end the copy of
// the UI's stderr, and the UI ends when it cannot print. Without a console
// stdout always fails.
type keepWriting struct{ w io.Writer }

func (k keepWriting) Write(p []byte) (int, error) {
	_, _ = k.w.Write(p)
	return len(p), nil
}

func (u *UI) once(ctx context.Context) error {
	ctx, kill := context.WithCancel(ctx)
	defer kill()
	u.mu.Lock()
	if u.held != nil {
		u.mu.Unlock()
		return errHeld
	}
	ended := make(chan struct{})
	u.ended, u.kill = ended, kill
	u.mu.Unlock()
	defer func() {
		u.mu.Lock()
		u.ended, u.kill = nil, nil
		u.mu.Unlock()
		close(ended)
	}()

	var args []string
	if u.Args != nil {
		args = u.Args()
	}
	var (
		cmd *exec.Cmd
		in  io.WriteCloser
		out io.ReadCloser
	)
	for try := 0; ; try++ {
		cmd = exec.CommandContext(ctx, u.Path, args...)
		cmd.Stderr = keepWriting{u.Log}
		var err error
		if in, err = cmd.StdinPipe(); err != nil {
			return err
		}
		if out, err = cmd.StdoutPipe(); err != nil {
			return err
		}
		// Closing stdin asks the UI to leave; it is killed only if it does not.
		cmd.Cancel = in.Close
		cmd.WaitDelay = quitTimeout
		if err = cmd.Start(); err == nil {
			break
		}
		if try >= startRetries || !lockedFile(err) || ctx.Err() != nil {
			return err
		}
		time.Sleep(startWait)
	}
	u.mu.Lock()
	u.stdin = in
	u.mu.Unlock()
	if u.OnStart != nil {
		u.OnStart()
	}
	u.read(out)
	err := cmd.Wait()
	u.mu.Lock()
	u.stdin = nil
	u.mu.Unlock()
	return err
}

func lockedFile(err error) bool {
	return errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_ACCESS_DENIED)
}

// read handles the messages of the UI until it closes its output.
func (u *UI) read(out io.Reader) {
	r := bufio.NewReader(out)
	for {
		line, err := r.ReadString('\n')
		line = strings.TrimRight(line, "\r\n")
		name, data, isMessage := strings.Cut(line, "\t")
		switch {
		case !isMessage:
			if line != "" {
				fmt.Fprintln(u.Log, line)
			}
		case u.OnEvent != nil:
			u.OnEvent(name, json.RawMessage(data))
		}
		if err != nil {
			return
		}
	}
}
