// Command mogugiheadless runs the mogugi backend without a window, for the
// native UI spike in native/. It serves the same port and routes.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"

	"github.com/mickey9910326/mogugi/internal/app"
)

func run(args []string, out, errOut io.Writer) int {
	fs := flag.NewFlagSet("mogugiheadless", flag.ContinueOnError)
	fs.SetOutput(errOut)
	replay := fs.String("replay", "", "重播 .pcapng、.ndjson 或戰鬥紀錄，不擷取遊戲")
	port := fs.Int("port", 0, "固定使用此 port（不寫入設定檔）")
	if err := fs.Parse(args); err != nil {
		return 2
	}

	app.InitRuntime()
	defer app.FlushRecords()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	// Two live backends would write the same records twice.
	srv, err := app.StartServer(ctx, app.ServerOptions{Port: *port, ProbeExisting: *port == 0})
	if err != nil {
		fmt.Fprintf(errOut, "啟動失敗：%v\n", err)
		return 1
	}
	if *replay != "" {
		if err := srv.Source.StartReplay(*replay, app.ReplayOptions{}); err != nil {
			fmt.Fprintf(errOut, "重播失敗：%v\n", err)
			return 1
		}
	}
	fmt.Fprintf(out, "mogugi 後端：http://127.0.0.1:%d\n按 Ctrl+C 結束\n", srv.Port)
	<-ctx.Done()
	return 0
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}
