// Command mogugislint is mogugi with the native UI of native/: this process
// captures and serves the data, a child process draws the windows.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"

	"github.com/mickey9910326/mogugi/internal/app"
	"github.com/mickey9910326/mogugi/internal/shell"
	"github.com/mickey9910326/mogugi/lib/util"
)

type options struct {
	replay   string
	port     int
	headless bool
}

func parse(args []string, errOut io.Writer) (o options, err error) {
	fs := flag.NewFlagSet("mogugi", flag.ContinueOnError)
	fs.SetOutput(errOut)
	fs.StringVar(&o.replay, "replay", "", "重播 .pcapng、.ndjson 或戰鬥紀錄，不擷取遊戲")
	fs.IntVar(&o.port, "port", 0, "固定使用此 port（不寫入設定檔）")
	fs.BoolVar(&o.headless, "headless", false, "只啟動後端，不開視窗")
	return o, fs.Parse(args)
}

func uiPath() string {
	if p := os.Getenv("MOGUGI_UI"); p != "" {
		return p
	}
	exe, err := os.Executable()
	if err != nil {
		return "mogugi-ui.exe"
	}
	return filepath.Join(filepath.Dir(exe), "mogugi-ui.exe")
}

// startError is the message for a server that did not start.
func startError(err error) string {
	var other *app.ExistingInstanceError
	if errors.As(err, &other) {
		return fmt.Sprintf("另一個 mogugi（版本 %s）正在執行，請先從系統匣結束它，再開啟這個版本。", other.Info.Version)
	}
	return fmt.Sprintf("啟動失敗：%v", err)
}

func run(o options, out io.Writer) error {
	inst, err := shell.Acquire(app.DataDir())
	if errors.Is(err, shell.ErrRunning) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("啟動失敗：%w", err)
	}
	app.InitRuntime()
	defer app.FlushRecords()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	// Two live backends would write the same records twice.
	srv, err := app.StartServer(ctx, app.ServerOptions{Port: o.port, ProbeExisting: o.port == 0})
	if err != nil {
		return errors.New(startError(err))
	}
	if o.replay != "" {
		if err := srv.Source.StartReplay(o.replay, app.ReplayOptions{}); err != nil {
			return fmt.Errorf("重播失敗：%w", err)
		}
	}
	if o.headless {
		fmt.Fprintf(out, "mogugi 後端：http://127.0.0.1:%d\n按 Ctrl+C 結束\n", srv.Port)
		<-ctx.Done()
		return nil
	}
	ui := &shell.UI{
		Path: uiPath(),
		Args: []string{"--child", "--port", strconv.Itoa(srv.Port), "--gamedata", app.GameDataDir()},
		Log:  util.NewLogger("ui").Writer(),
	}
	inst.OnShow(ui.Show)
	if err := ui.Run(ctx); err != nil {
		return fmt.Errorf("視窗無法開啟：%w", err)
	}
	return nil
}

func main() {
	o, err := parse(os.Args[1:], os.Stderr)
	if err != nil {
		os.Exit(2)
	}
	if err := run(o, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		if !o.headless {
			shell.Dialog(err.Error())
		}
		os.Exit(1)
	}
}
