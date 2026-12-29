package license

import (
	"testing"
	"time"
)

// setupGrace installs an expired code; seenValid makes it one this process
// saw working before it lapsed. The returned flag is the hold.
func setupGrace(t *testing.T, seenValid bool) (hold *bool) {
	t.Helper()
	priv := setupActivated(t)
	writeActivatedAt(t, priv, time.Now().Add(-31*24*time.Hour).Unix())
	d, err := readLicenseData()
	if err != nil {
		t.Fatal(err)
	}
	h := true
	graceMu.Lock()
	graceCode = ""
	if seenValid {
		graceCode = d.Code
	}
	graceMu.Unlock()
	SetExpiryHold(func() bool { return h })
	t.Cleanup(func() {
		SetExpiryHold(nil)
		graceMu.Lock()
		graceCode = ""
		graceMu.Unlock()
	})
	return &h
}

func identityOK() bool {
	_, _, ok := Identity()
	return ok
}

func TestGraceLastsUntilTheRunEnds(t *testing.T) {
	hold := setupGrace(t, true)
	for i := 0; i < 2; i++ { // the second Identity comes from the cache
		if !Status() || !identityOK() {
			t.Fatal("expired mid-run: want still active")
		}
	}
	if _, ok := Code(); ok {
		t.Fatal("Code() returned an expired code: the server would reject it")
	}
	*hold = false
	if identityOK() || Status() {
		t.Fatal("run ended: want inactive")
	}
	*hold = true
	if Status() || identityOK() {
		t.Fatal("the next run must not revive an expired code")
	}
}

func TestNoGraceForACodeNeverSeenValid(t *testing.T) {
	setupGrace(t, false)
	if Status() || identityOK() {
		t.Fatal("started with an expired code: want inactive")
	}
}

func TestGraceStillChecksTheMAC(t *testing.T) {
	setupGrace(t, true)
	d, _ := readLicenseData()
	d.MAC = "deadbeef"
	_ = writeLicenseData(*d)
	if Status() {
		t.Fatal("Status=true with a tampered MAC during grace")
	}
}

func TestValidCodeIsRememberedForGrace(t *testing.T) {
	priv := setupActivated(t)
	code := mintCode(t, priv, time.Now().Unix(), 42, "u")
	if err := Activate(code); err != nil {
		t.Fatal(err)
	}
	if !Status() {
		t.Fatal("Status=false after Activate")
	}
	graceMu.Lock()
	defer graceMu.Unlock()
	if graceCode != code {
		t.Fatal("a valid code was not remembered")
	}
}
