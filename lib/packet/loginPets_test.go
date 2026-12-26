package packet

import (
	"reflect"
	"testing"
)

const testCharacter = uint64(1)<<52 + 7

// loginReply is a made-up 0x23: a server, unknown fields, the two lists, the tail.
func loginReply(characters, pets []uint64) Message {
	b, h, i := NewMessageElemByte, NewMessageElemShort, NewMessageElemInt
	q, s := NewMessageElemLong, NewMessageElemString
	msg := Message{b(0), s("account"), s("account"), q(5), b(0), b(1),
		s("server"), h(0), h(0), i(1), s("channel"), i(1), i(0), i(0), h(0), b(0), q(1), h(0), b(1)}
	msg = append(msg, h(uint16(len(characters))))
	for _, eid := range characters {
		msg = append(msg, s("server"), q(eid), s("someone"), b(0), q(0), i(0), b(0), b(0), b(1), q(9))
	}
	msg = append(msg, h(uint16(len(pets))))
	for _, eid := range pets {
		msg = append(msg, s("server"), q(eid), s("a pet"), b(0), q(0), i(500), q(9), q(0), i(0), b(0))
	}
	return append(msg, h(0), h(0), h(0), i(0))
}

func TestParseLoginReply(t *testing.T) {
	characters, pets := []uint64{testCharacter, testCharacter + 1}, []uint64{1<<52 + 1<<40 + 1, 1<<52 + 1<<40 + 2, 1<<52 + 1<<40 + 3}
	got, err := ParseLoginReply(loginReply(characters, pets))
	if err != nil || !reflect.DeepEqual(got, LoginReply{Characters: characters, Pets: pets}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	got, err = ParseLoginReply(loginReply(characters, nil))
	if err != nil || len(got.Characters) != 2 || got.Pets == nil || len(got.Pets) != 0 {
		t.Errorf("no pets: %+v, %v", got, err)
	}

	msg := loginReply(characters, pets)
	longer := append(append(Message{}, msg...), NewMessageElemInt(0))
	for name, bad := range map[string]Message{
		"empty": nil, "refused": msg[:1], "cut short": msg[:len(msg)-1], "longer": longer,
		"no characters": loginReply(nil, pets), "not characters": loginReply(pets, pets),
	} {
		if got, err := ParseLoginReply(bad); err == nil {
			t.Errorf("%s: read as %+v", name, got)
		}
	}
}

func petInfo(eid uint64, race uint32) Message {
	s := NewMessageElemString
	return Message{NewMessageElemByte(1), s("server"), NewMessageElemLong(eid), NewMessageElemByte(2),
		s("a pet"), s(""), s(""), NewMessageElemInt(race), NewMessageElemByte(0)}
}

func TestParsePetInfo(t *testing.T) {
	if eid, race, ok := ParsePetInfo(petInfo(77, 524)); !ok || eid != 77 || race != 524 {
		t.Errorf("got %d %d %v", eid, race, ok)
	}
	for _, bad := range []Message{nil, petInfo(77, 524)[:7], petInfo(77, 0), petInfo(77, 524)[1:]} {
		if _, _, ok := ParsePetInfo(bad); ok {
			t.Errorf("accepted %d elements", len(bad))
		}
	}
}
