package app

import (
	_ "embed"
	"net/http"
)

// licensesTxt names the third-party parts of the program, which their licences
// ask for; tools/third-party.mjs writes it.
//
//go:embed licenses.txt
var licensesTxt []byte

func httpHandlerLicenses(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write(licensesTxt)
}
