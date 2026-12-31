//go:build windows

// Command bench measures what mogugi costs: how fast it starts, its memory and
// the CPU it takes in a fight.
//
// Every run is a copy with data of its own on a desktop nobody sees, and only
// replays, so it can run beside a mogugi that is capturing.
package main

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"time"
)

const usage = `bench — 量 mogugi 的啟動時間、記憶體與戰鬥中的 CPU（每個版本約 1 分多鐘）

用法（在 repo 根目錄）：
  go run ./tools/bench                 量 bin/mogugi.exe
  go run ./tools/bench <exe> [<exe>…]  依序量多個版本，方便比較（只限原生介面的版本）

選項：
  -runs N          啟動時間量幾次，取中位數（預設 3）
  -fixtures <目錄>  錄製檔的位置（預設為 MOGUGI_FIXTURES，再來是 ../mogugi-fixtures）
  -license <檔案>   已啟用的 license.dat（預設 bin/license.dat）
`

const (
	smallLog = "native/tests/fixtures/small.ndjson"
	config   = `savePcapng = false
savePacketLog = false
autoOpenBrowser = false
autoPort = false
autoCheckUpdate = false
contributeDrops = false
memoryLimitMB = 150
trayHintShown = true

[window]
x = 60
y = 60
width = 1180
height = 800
maximized = false

[ui]
tabPlace = "left"
tabLabels = "icon"
`
	// The recording loads at once, rests for 15 s and then goes on for 45 s as it happened.
	loadedAt   = 13 * time.Second
	fightAt    = 20 * time.Second
	fightTakes = 30 * time.Second
	tabs       = 8
)

type result struct {
	exe                  string
	start                time.Duration
	idle, loaded, toured memory
	backendCPU, uiCPU    float64
}

type memory struct{ backend, ui float64 }

func (u memory) String() string {
	return fmt.Sprintf("%.0f MB（後端 %.0f，介面 %.0f）", u.backend+u.ui, u.backend, u.ui)
}

type options struct {
	runs              int
	fixtures, license string
}

func main() {
	var o options
	flag.Usage = func() { fmt.Fprint(os.Stderr, usage) }
	flag.IntVar(&o.runs, "runs", 3, "")
	flag.StringVar(&o.fixtures, "fixtures", defaultFixtures(), "")
	flag.StringVar(&o.license, "license", "bin/license.dat", "")
	flag.Parse()
	exes := flag.Args()
	if len(exes) == 0 {
		exes = []string{"bin/mogugi.exe"}
	}
	// The desktop belongs to the thread.
	runtime.LockOSThread()
	if err := run(exes, o); err != nil {
		fmt.Fprintln(os.Stderr, "量測失敗：", err)
		os.Exit(1)
	}
}

func defaultFixtures() string {
	if d := os.Getenv("MOGUGI_FIXTURES"); d != "" {
		return d
	}
	return "../mogugi-fixtures"
}

func run(exes []string, o options) error {
	for _, f := range append([]string{o.license, smallLog, filepath.Join(o.fixtures, "bench/raid.ndjson.gz")}, exes...) {
		if _, err := os.Stat(f); err != nil {
			return err
		}
	}
	if err := useHiddenDesktop(); err != nil {
		return err
	}
	for _, exe := range exes {
		r, err := measure(exe, o)
		if err != nil {
			return fmt.Errorf("%s：%w", exe, err)
		}
		fmt.Printf("%s\n", r.exe)
		fmt.Printf("  啟動到出現視窗    %.2f 秒\n", r.start.Seconds())
		fmt.Printf("  剛開啟的記憶體    %v\n", r.idle)
		fmt.Printf("  載入一場戰鬥      %v\n", r.loaded)
		fmt.Printf("  每個分頁都開過    %v\n", r.toured)
		fmt.Printf("  戰鬥中的 CPU      單一核心的 %.1f%%（後端 %.1f，介面 %.1f）\n", r.backendCPU+r.uiCPU, r.backendCPU, r.uiCPU)
	}
	return nil
}

func measure(exe string, o options) (r result, err error) {
	r.exe = exe
	dir, err := os.MkdirTemp("", "mogugi-bench-")
	if err != nil {
		return r, err
	}
	defer os.RemoveAll(dir)
	// A copy: mogugi unpacks its UI beside itself, where another version may be running.
	copied := filepath.Join(dir, "mogugi.exe")
	if err := copyFile(exe, copied); err != nil {
		return r, err
	}
	gamedata, err := filepath.Abs(filepath.Join(filepath.Dir(exe), "gamedata"))
	if err != nil {
		return r, err
	}
	begin := func(name, replay, from string) (*app, error) {
		data := filepath.Join(dir, name)
		if from != "" {
			if err := os.CopyFS(data, os.DirFS(from)); err != nil {
				return nil, err
			}
		} else if err := os.MkdirAll(data, 0o755); err != nil {
			return nil, err
		}
		if err := copyFile(o.license, filepath.Join(data, "license.dat")); err != nil {
			return nil, err
		}
		if err := os.WriteFile(filepath.Join(data, "mogugi-config.toml"), []byte(config), 0o644); err != nil {
			return nil, err
		}
		replay, err := filepath.Abs(replay)
		if err != nil {
			return nil, err
		}
		return startApp(copied, replay, data, gamedata)
	}

	var starts []time.Duration
	for i := range o.runs + 1 {
		a, err := begin(fmt.Sprintf("start%d", i), smallLog, "")
		if err != nil {
			return r, err
		}
		if i > 0 { // The first start unpacks the UI.
			starts = append(starts, a.shown)
		}
		if i == o.runs {
			time.Sleep(5 * time.Second)
			r.idle, err = a.memory()
		}
		a.stop()
		if err != nil {
			return r, err
		}
	}
	slices.Sort(starts)
	r.start = starts[len(starts)/2]

	a, err := begin("fight", filepath.Join(o.fixtures, "bench/raid.ndjson.gz"), filepath.Join(o.fixtures, "bench/data"))
	if err != nil {
		return r, err
	}
	defer a.stop()
	a.waitUntil(loadedAt)
	if r.loaded, err = a.memory(); err != nil {
		return r, err
	}
	a.waitUntil(fightAt)
	b0, u0, err := a.cpu()
	if err != nil {
		return r, err
	}
	t0 := time.Now()
	time.Sleep(fightTakes)
	b1, u1, err := a.cpu()
	if err != nil {
		return r, err
	}
	share := func(d time.Duration) float64 { return d.Seconds() / time.Since(t0).Seconds() * 100 }
	r.backendCPU, r.uiCPU = share(b1-b0), share(u1-u0)

	seen := map[uint32]bool{}
	for i := range tabs {
		a.openTab(i)
		time.Sleep(time.Second)
	}
	time.Sleep(3 * time.Second)
	if r.toured, err = a.memory(); err != nil {
		return r, err
	}
	// After the measurement, as looking takes memory too: did the clicks open the tabs?
	for i := range tabs {
		a.openTab(i)
		time.Sleep(300 * time.Millisecond)
		sum, err := a.tabStrip()
		if err != nil {
			return r, err
		}
		seen[sum] = true
	}
	if len(seen) != tabs {
		return r, errors.New("沒有切換到每一個分頁，請檢查 openTab 的位置是否還符合 shell.slint 的 SideBar")
	}
	return r, nil
}

func copyFile(from, to string) error {
	b, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	return os.WriteFile(to, b, 0o755)
}
