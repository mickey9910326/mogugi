// Command mogugi captures and serves the data; a child process, the program of
// native/, draws the windows.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"

	"github.com/mickey9910326/mogugi/internal/app"
	"github.com/mickey9910326/mogugi/internal/shell"
	"github.com/mickey9910326/mogugi/internal/tts"
)

const usage = `mogugi — 瑪奇傷害計量器

用法：
  mogugi                  即時擷取（自動偵測遊戲連線）
  mogugi --replay <檔案>  重播 .pcapng、.ndjson 或戰鬥紀錄，不擷取遊戲
  mogugi --port <N>       固定使用此 port（不寫入設定檔）
  mogugi --headless       只啟動後端，不開視窗
  mogugi --version        顯示版本

環境變數：
  MOGUGI_DATA_DIR     資料目錄（預設為 mogugi.exe 所在目錄），
                      存放 logs、items_log、license.dat、mogugi-config.toml
                      （設定後不自動套用更新）
`

type options struct {
	replay   string
	port     int
	headless bool
	version  bool
}

func parse(args []string, errOut io.Writer) (o options, err error) {
	fs := flag.NewFlagSet("mogugi", flag.ContinueOnError)
	fs.SetOutput(errOut)
	fs.StringVar(&o.replay, "replay", "", "重播 .pcapng、.ndjson 或戰鬥紀錄，不擷取遊戲")
	fs.IntVar(&o.port, "port", 0, "固定使用此 port（不寫入設定檔）")
	fs.BoolVar(&o.headless, "headless", false, "只啟動後端，不開視窗")
	fs.BoolVar(&o.version, "version", false, "顯示版本")
	fs.Usage = func() { fmt.Fprint(errOut, usage) }
	return o, fs.Parse(args)
}

// startError is the message for a server that did not start.
func startError(err error) string {
	var other *app.ExistingInstanceError
	if errors.As(err, &other) {
		return fmt.Sprintf("另一個 mogugi（版本 %s）正在執行，請先從系統匣結束它，再開啟這個版本。", other.Info.Version)
	}
	var pe *app.PortError
	if errors.As(err, &pe) {
		return pe.Error()
	}
	return fmt.Sprintf("啟動失敗：%v", err)
}

// lan reports whether others on the network may open the web page.
func lan(o options) bool { return !o.headless && app.AllowLan() }

func run(ctx context.Context, o options, out io.Writer) error {
	if !o.headless && !shell.WaitForOtherInstance() {
		return nil
	}
	inst, err := shell.Acquire(app.DataDir())
	if errors.Is(err, shell.ErrRunning) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("啟動失敗：%w", err)
	}
	app.InitRuntime()
	defer app.FlushRecords()
	// Past the lock: no other instance is in the middle of an update.
	if exe, err := os.Executable(); err == nil {
		shell.CleanupAfterUpdate(exe, app.GameDataDir())
	}
	shell.RemoveWebviewCache(app.DataDir())
	// Two live backends would write the same records twice.
	srv, err := app.StartServer(ctx, app.ServerOptions{Port: o.port, ProbeExisting: o.port == 0, AllowLan: lan(o), WebAlways: o.headless,
		OnServeError: func(err error) {
			shell.Dialog(fmt.Sprintf("網頁服務意外停止：%v", err))
			os.Exit(1)
		},
	})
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
	if err := shell.Run(ctx, srv, inst); err != nil {
		return fmt.Errorf("視窗無法開啟：%w", err)
	}
	return nil
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == tts.WorkerFlag {
		if tts.RunWorker(os.Args[2], os.Stdin, os.Stdout) != nil {
			os.Exit(1)
		}
		return
	}
	shell.SetDPIAware()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	shell.AttachConsole(stop)
	// An elevated or updated start waits here for the old process to exit.
	o, err := parse(shell.WaitForRelaunch(os.Args[1:]), os.Stdout)
	switch {
	case errors.Is(err, flag.ErrHelp):
		return
	case err != nil:
		os.Exit(2)
	case o.version:
		fmt.Printf("mogugi v%s\n", app.Version)
		return
	}
	if err := run(ctx, o, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		if !o.headless {
			shell.Dialog(err.Error())
		}
		os.Exit(1)
	}
}
