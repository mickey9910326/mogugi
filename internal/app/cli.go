package app

import (
	"fmt"
	"runtime/debug"

	"github.com/mickey9910326/mogugi/lib/util"
)

// InitRuntime opens the log file, loads the config and opens items.db.
func InitRuntime() {
	logFilePath := DataPath("logs", fmt.Sprintf("mogugi_%s.log", util.StartStamp))
	if err := util.LogInit(logFilePath); err != nil {
		logger.Println("LogInit failed:", err)
	}
	logger.Printf("log file: %s", logFilePath)
	// Route fatal runtime errors and goroutine panics into the log too.
	if f := util.LogFile(); f != nil {
		if err := debug.SetCrashOutput(f, debug.CrashOptions{}); err != nil {
			logger.Println("SetCrashOutput failed:", err)
		}
	}

	cfgPath := appConfigPath()
	cfg, loadErr, created := loadAppConfig(cfgPath)
	appCfg, appCfgLoadError = cfg, loadErr
	port, noPcapFile, noBrowser, autoPort = cfg.Port, !cfg.SavePcapng, !cfg.AutoOpenBrowser, cfg.AutoPort
	savePacketLogRun = cfg.SavePacketLog
	switch {
	case created:
		logger.Printf("config: wrote defaults to %s", cfgPath)
	case loadErr != "":
		logger.Printf("config: %s (%s)", loadErr, cfgPath)
	default:
		logger.Printf("config: %s", cfgPath)
	}

	if db, err := openItemStore(DataPath("items_log", "items.db")); err != nil {
		itemLogger.Printf("open item store failed: %v", err)
	} else {
		itemDB = db
	}
	logger.Printf("* mogugi v%s (fork from dilmatulgi)", Version)
}

// FlushRecords waits until the records on their way are in items.db; call it
// before the process ends.
func FlushRecords() {
	if itemDB != nil {
		itemDB.flush()
	}
}
