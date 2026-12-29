package license

import (
	"sync"
	"time"
)

// A code that expires mid-dungeon keeps working until the run ends, so nobody
// has to log in during a fight. Only a code seen valid by this process
// qualifies, and once the run ends it never comes back.
var (
	graceMu   sync.Mutex
	graceCode string      // last code seen inside its window; "" once its grace ended
	holdFn    func() bool // reports whether expiry should wait
)

// SetExpiryHold sets the check that postpones expiry while it returns true.
func SetExpiryHold(hold func() bool) {
	graceMu.Lock()
	defer graceMu.Unlock()
	holdFn = hold
}

// codeUsable reports whether an otherwise verified code may still be used:
// inside its window, or expired while the hold applies.
func codeUsable(code string, issuedAt int64) bool {
	graceMu.Lock()
	defer graceMu.Unlock()
	if !codeExpired(issuedAt, time.Now().Unix()) {
		graceCode = code
		return true
	}
	if graceCode == "" || graceCode != code {
		return false
	}
	if holdFn != nil && holdFn() {
		return true
	}
	graceCode = ""
	return false
}
