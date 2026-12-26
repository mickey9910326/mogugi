package app

import (
	"slices"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// accountPets is the pets of the last login. They belong to the account, so
// they count for each of its characters and for no other.
type accountPets struct {
	at         int64
	failed     bool // this version cannot read them
	characters []uint64
	order      []uint64          // entity ids; they stay in here
	races      map[uint64]uint32 // by entity id
}

// handleLoginReply starts a new list: the pets follow one by one.
func (t *eventPublisher) handleLoginReply(p *packet.GamePacket) {
	a := &accountPets{at: p.At.Unix(), races: map[uint64]uint32{}}
	reply, err := packet.ParseLoginReply(p.Msg)
	if err != nil {
		itemLogger.Printf("pets: %v", err)
		a.failed = true
	}
	a.characters, a.order = reply.Characters, reply.Pets
	t.Lock()
	t.pets = a
	t.Unlock()
	if a.failed || len(a.order) == 0 {
		t.publishOwnerPets(a.at)
		t.publishOwnerReads(a.at)
	}
}

func (t *eventPublisher) handlePetInfo(p *packet.GamePacket) {
	eid, race, ok := packet.ParsePetInfo(p.Msg)
	t.Lock()
	a := t.pets
	if a == nil || a.failed || (ok && !slices.Contains(a.order, eid)) {
		t.Unlock()
		return
	}
	if ok {
		a.races[eid] = race
	} else {
		a.failed = true
		itemLogger.Printf("pets: unexpected 0x3D of %d elements", len(p.Msg))
	}
	done := a.failed || len(a.races) == len(a.order)
	t.Unlock()
	if done {
		t.publishOwnerPets(p.At.Unix())
		t.publishOwnerReads(p.At.Unix())
	}
}

// ownerPetsLocked has null races unless the whole list of the owner's account
// was read. Caller holds t.Lock.
func (t *eventPublisher) ownerPetsLocked(at int64) *event.EventOwnerPets {
	e := &event.EventOwnerPets{EventBase: event.EventBase{EventId: event.EventIdOwnerPets, At: at, Id: strconv.FormatUint(t.ownerId, 10)}}
	a := t.pets
	if a == nil || a.failed || len(a.races) != len(a.order) || !slices.Contains(a.characters, t.ownerId) {
		return e
	}
	e.Races = make([]uint32, len(a.order))
	for i, eid := range a.order {
		e.Races[i] = a.races[eid]
	}
	return e
}

// petsReadLocked is null when the login of the owner's account was not seen.
// An unreadable one cannot be told apart by account. Caller holds t.Lock.
func (t *eventPublisher) petsReadLocked() *event.ReadState {
	if a := t.pets; a != nil && a.failed {
		return &event.ReadState{At: a.at, Failed: true}
	}
	if t.ownerPetsLocked(0).Races == nil {
		return nil
	}
	return &event.ReadState{At: t.pets.at}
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
	if e.Races == nil && !t.petsSent {
		t.Unlock()
		return
	}
	t.petsSent = e.Races != nil
	t.Unlock()
	t.publish(e)
}
