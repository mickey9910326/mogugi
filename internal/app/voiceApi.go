package app

import (
	"encoding/json"
	"net/http"
	"sync"

	"github.com/mickey9910326/mogugi/internal/tts"
)

var voiceService = sync.OnceValue(func() *tts.Service { return tts.New(DataPath("voice")) })

func registerVoiceRoutes(mux *http.ServeMux) {
	post := func(path string, fn func(w http.ResponseWriter, r *http.Request) error) {
		mux.Handle(path, requireLicense(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !requirePost(w, r) {
				return
			}
			if err := fn(w, r); err != nil {
				writeConfigError(w, http.StatusBadRequest, err.Error())
			}
		})))
	}
	status := func(w http.ResponseWriter) error {
		writeLicenseJSON(w, http.StatusOK, voiceService().Status())
		return nil
	}
	mux.Handle("/api/voice", requireLicense(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _ = status(w) })))
	post("/api/voice/prepare", func(w http.ResponseWriter, r *http.Request) error {
		var q tts.Request
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<18)).Decode(&q); err != nil {
			return err
		}
		c, err := voiceService().Prepare(q)
		if err == nil {
			writeLicenseJSON(w, http.StatusOK, c)
		}
		return err
	})
	then := func(do func(id string) error) func(http.ResponseWriter, *http.Request) error {
		return func(w http.ResponseWriter, r *http.Request) error {
			if err := do(r.URL.Query().Get("model")); err != nil {
				return err
			}
			return status(w)
		}
	}
	post("/api/voice/download", then(func(id string) error { return voiceService().Download(id) }))
	post("/api/voice/delete", then(func(id string) error { return voiceService().Delete(id) }))
	post("/api/voice/clear", then(func(string) error { return voiceService().Clear() }))
	post("/api/voice/generate", func(w http.ResponseWriter, r *http.Request) error {
		var v tts.Voice
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<12)).Decode(&v); err != nil {
			return err
		}
		if err := voiceService().Generate(v, r.URL.Query().Get("again") == "1"); err != nil {
			return err
		}
		return status(w)
	})
}
