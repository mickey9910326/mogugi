package app

import (
	"slices"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// petLogin is the last login: its pets follow one by one.
type petLogin struct {
	at      int64
	account string // hash; empty when not even that was read
	failed  bool   // this version cannot read them
	order   []uint64
	pets    map[uint64]event.OwnerPet // by entity id; the ids stay in here
}

// petList is the pets of an account. They count for each of its characters and
// for no other.
type petList struct {
	recordRead
	pets []event.OwnerPet
}

// handleLoginReply starts a new list. The one before stays in use until the new
// one is complete.
func (t *eventPublisher) handleLoginReply(p *packet.GamePacket) {
	l := &petLogin{at: p.At.Unix(), pets: map[uint64]event.OwnerPet{}}
	reply, err := packet.ParseLoginReply(p.Msg)
	if reply.Account != "" {
		l.account = accountHash(reply.Account)
	}
	if err != nil {
		itemLogger.Printf("pets: %v", err)
		l.failed = true
	}
	l.order = reply.Pets
	t.Lock()
	t.petLogin = l
	if !l.failed {
		t.setAccountLocked(l.account, reply.Characters)
	}
	done := t.finishPetsLocked()
	t.Unlock()
	if done {
		t.publishOwnerPets(l.at)
		t.publishOwnerReads(l.at)
	}
}

func (t *eventPublisher) handlePetInfo(p *packet.GamePacket) {
	pet, ok := packet.ParsePetInfo(p.Msg)
	t.Lock()
	l := t.petLogin
	if l == nil || l.failed || (ok && !slices.Contains(l.order, pet.Eid)) {
		t.Unlock()
		return
	}
	if ok {
		l.pets[pet.Eid] = event.OwnerPet{Race: pet.Race, Level: pet.Level, Cumulated: pet.Cumulated}
	} else {
		l.failed = true
		itemLogger.Printf("pets: unexpected 0x3D of %d elements", len(p.Msg))
	}
	done := t.finishPetsLocked()
	t.Unlock()
	if done {
		t.publishOwnerPets(p.At.Unix())
		t.publishOwnerReads(p.At.Unix())
	}
}

// finishPetsLocked puts a complete list in use, and reports whether the login
// has nothing more to wait for. Caller holds t.Lock.
func (t *eventPublisher) finishPetsLocked() bool {
	l := t.petLogin
	if l.failed || len(l.pets) != len(l.order) {
		return l.failed
	}
	pets := make([]event.OwnerPet, len(l.order))
	for i, eid := range l.order {
		pets[i] = l.pets[eid]
	}
	setIn(&t.petLists, l.account, petList{recordRead: recordRead{at: l.at}, pets: pets})
	t.saveRecord(l.account, recordPets, l.at, pets)
	return true
}

// ownerPetsLocked has null pets unless the account of the owner is known and
// its list was read. Caller holds t.Lock.
func (t *eventPublisher) ownerPetsLocked(at int64) *event.EventOwnerPets {
	e := &event.EventOwnerPets{EventBase: event.EventBase{EventId: event.EventIdOwnerPets, At: at, Id: strconv.FormatUint(t.ownerId, 10)}}
	if account, ok := t.accounts[t.ownerId]; ok {
		e.Pets = t.petLists[account].pets
	}
	return e
}

// petsReadLocked is null when no login of the owner's account was seen. An
// unreadable login counts unless it is known to be of another account.
// Caller holds t.Lock.
func (t *eventPublisher) petsReadLocked() *event.ReadState {
	account, known := t.accounts[t.ownerId]
	var read recordRead
	if known {
		read = t.petLists[account].recordRead
	}
	if l := t.petLogin; l != nil && l.failed && (!known || l.account == "" || l.account == account) {
		read.failed = true
	}
	return read.state()
}

// publishOwnerPets sends the list, or null after a list that may be of another
// account. Nothing before the character is known.
func (t *eventPublisher) publishOwnerPets(at int64) {
	t.Lock()
	if t.ownerId == 0 {
		t.Unlock()
		return
	}
	e := t.ownerPetsLocked(at)
	if e.Pets == nil && !t.petsSent {
		t.Unlock()
		return
	}
	t.petsSent = e.Pets != nil
	t.Unlock()
	t.publish(e)
}
