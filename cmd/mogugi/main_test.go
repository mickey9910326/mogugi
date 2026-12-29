package main

import (
	"errors"
	"flag"
	"io"
	"strings"
	"testing"
)

func TestParse(t *testing.T) {
	o, err := parse([]string{"--replay", "a.ndjson", "--port", "9", "--headless"}, io.Discard)
	if err != nil || o != (options{replay: "a.ndjson", port: 9, headless: true}) {
		t.Errorf("got %+v, %v", o, err)
	}
	var out strings.Builder
	if _, err := parse([]string{"-h"}, &out); !errors.Is(err, flag.ErrHelp) || !strings.Contains(out.String(), "MOGUGI_DATA_DIR") {
		t.Errorf("help: %v %q", err, out.String())
	}
	if _, err := parse([]string{"--bogus"}, io.Discard); err == nil {
		t.Error("an unknown flag is accepted")
	}
}
