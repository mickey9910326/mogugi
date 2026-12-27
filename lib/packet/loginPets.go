package packet

import (
	"errors"
	"slices"
)

// LoginReply is what is used of 0x23: the account and the entity ids of its
// characters and pets, without partners and Fynni pets.
type LoginReply struct {
	Account    string // plain, the same as in BankList
	Characters []uint64
	Pets       []uint64
}

const (
	loginCharacterShape = "SqSbqibbbq"
	loginPetShape       = "SqSbqiqqib"
	// Blocks of entity ids, id >> 40. The list has partners (0x1003) and
	// Fynni pets (0x1004) too, which are other systems of the game.
	ownCharacterBlock = 0x1000
	petBlock          = 0x1001
)

// ParseLoginReply finds the two lists by their shape, up to the very end of
// the message: the fields before them vary with the servers and the client.
// Failing at that still returns the account.
func ParseLoginReply(msg Message) (LoginReply, error) {
	head := &profileWalker{msg: msg}
	head.skip("b")
	if !head.peekIs(MessageElemTypeString) {
		return LoginReply{}, errors.New("0x23: no account")
	}
	reply := LoginReply{Account: msg[1].Data().(string)}
	if reply.Account == "" {
		return LoginReply{}, errors.New("0x23: no account")
	}
	for i := range msg {
		w := &profileWalker{msg: msg, i: i}
		if !w.peekIs(MessageElemTypeShort) {
			continue
		}
		characters := w.loginList(loginCharacterShape)
		if len(characters) == 0 || characters[0]>>40 != ownCharacterBlock {
			continue
		}
		pets := w.loginList(loginPetShape)
		// Two lists of unknown use, empty for most accounts.
		w.each(int(w.u16()), func() { w.skip("bqiqqi") })
		w.each(int(w.u16()), func() { w.skip("bqiiqqi") })
		w.skip("hi")
		if w.end() {
			pets = slices.DeleteFunc(pets, func(eid uint64) bool { return eid>>40 != petBlock })
			reply.Characters, reply.Pets = characters, pets
			return reply, nil
		}
	}
	return reply, errors.New("0x23: no character and pet list")
}

// loginList reads a Short count and the entity ids, the second field of each record.
func (w *profileWalker) loginList(shape string) []uint64 {
	eids := []uint64{}
	w.each(int(w.u16()), func() {
		w.skip(shape[:1])
		eids = append(eids, w.u64())
		w.skip(shape[2:])
	})
	return eids
}

// PetInfo is one pet of the account.
type PetInfo struct {
	Eid  uint64
	Race uint32
	// Level is the current level and Cumulated the CCumulatedLevel of the
	// earlier lives, without the current one. Both nil when unread.
	Level     *uint16
	Cumulated *uint32
}

// ParsePetInfo reads a 0x3D, sent once for each pet of the login reply.
func ParsePetInfo(msg Message) (PetInfo, bool) {
	w := &profileWalker{msg: msg}
	pet := PetInfo{}
	w.skip("bS")
	pet.Eid = w.u64()
	w.skip("bSSS")
	pet.Race = w.u32()
	if w.err != nil || pet.Race == 0 {
		return PetInfo{}, false
	}
	w.skip("bhbhiffffiiibibiiifSbb")
	level, cumulated := w.u16(), w.u32()
	if w.err == nil && level != 0 {
		pet.Level, pet.Cumulated = &level, &cumulated
	}
	return pet, true
}
