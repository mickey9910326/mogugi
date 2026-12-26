package packet

import "errors"

// LoginReply is what is used of 0x23: the entity ids of the account's
// characters and pets.
type LoginReply struct {
	Characters []uint64
	Pets       []uint64
}

const (
	loginCharacterShape = "SqSbqibbbq"
	loginPetShape       = "SqSbqiqqib"
	loginTailShape      = "hhhi"
	ownCharacterBlock   = 1 << 12 // entity id >> 40
)

// ParseLoginReply finds the two lists by their shape, up to the very end of
// the message: the fields before them vary with the servers and the client.
func ParseLoginReply(msg Message) (LoginReply, error) {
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
		w.skip(loginTailShape)
		if w.end() {
			return LoginReply{Characters: characters, Pets: pets}, nil
		}
	}
	return LoginReply{}, errors.New("0x23: no character and pet list")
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

// ParsePetInfo reads a 0x3D, sent once for each pet of the login reply: its
// entity id and race id.
func ParsePetInfo(msg Message) (eid uint64, race uint32, ok bool) {
	w := &profileWalker{msg: msg}
	w.skip("bS")
	eid = w.u64()
	w.skip("bSSS")
	race = w.u32()
	return eid, race, w.err == nil && race != 0
}
