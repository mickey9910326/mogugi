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
	if err != nil || !reflect.DeepEqual(got, LoginReply{Account: "account", Characters: characters, Pets: pets}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	got, err = ParseLoginReply(loginReply(characters, nil))
	if err != nil || len(got.Characters) != 2 || got.Pets == nil || len(got.Pets) != 0 {
		t.Errorf("no pets: %+v, %v", got, err)
	}

	// Two more lists follow, mostly empty.
	b, h, i, q := NewMessageElemByte, NewMessageElemShort, NewMessageElemInt, NewMessageElemLong
	body := loginReply(characters, pets)
	body = body[:len(body)-4]
	tail := append(append(Message{}, body...), h(1), b(0), q(1), i(0), q(0), q(0), i(0), h(1), b(0), q(1), i(0), i(0), q(0), q(0), i(0), h(0), i(0))
	if got, err := ParseLoginReply(tail); err != nil || !reflect.DeepEqual(got.Pets, pets) {
		t.Errorf("filled lists at the end: %+v, %v", got, err)
	}

	fynni := uint64(1)<<52 + 4<<40 + 1
	got, err = ParseLoginReply(loginReply(characters, []uint64{fynni, pets[0]}))
	if err != nil || !reflect.DeepEqual(got.Pets, pets[:1]) {
		t.Errorf("a Fynni pet is no pet: %+v, %v", got, err)
	}

	msg := loginReply(characters, pets)
	if got, err := ParseLoginReply(msg[:8]); err == nil || got.Account != "account" {
		t.Errorf("cut short: %+v, %v, want the account", got, err)
	}
	longer := append(append(Message{}, msg...), NewMessageElemInt(0))
	for name, bad := range map[string]Message{
		"no account": append(Message{b(1), i(0)}, msg[2:]...), "empty": nil, "refused": msg[:1], "cut short": msg[:len(msg)-1], "longer": longer,
		"no characters": loginReply(nil, pets), "not characters": loginReply(pets, pets),
	} {
		if got, err := ParseLoginReply(bad); err == nil {
			t.Errorf("%s: read as %+v", name, got)
		}
	}
}

func petInfo(eid uint64, race uint32, level uint16, cumulated uint32) Message {
	b, h, i := NewMessageElemByte, NewMessageElemShort, NewMessageElemInt
	f, s := NewMessageElemFloat, NewMessageElemString
	return Message{b(1), s("server"), NewMessageElemLong(eid), b(2), s("a pet"), s(""), s(""), i(race),
		b(0), h(0), b(0), h(0), i(17), f(1), f(1), f(1), f(1), i(1), i(2), i(3), b(0), i(0), b(0), i(4), i(5), i(6), f(0), s(""), b(0), b(0),
		h(level), i(cumulated), h(12)}
}

func TestParsePetInfo(t *testing.T) {
	got, ok := ParsePetInfo(petInfo(77, 524, 44, 20000))
	if !ok || got.Eid != 77 || got.Race != 524 || got.Level == nil || *got.Level != 44 || *got.Cumulated != 20000 {
		t.Errorf("got %+v %v", got, ok)
	}
	// Another layout behind the race leaves the levels unread, not the pet.
	for name, msg := range map[string]Message{
		"cut short": petInfo(77, 524, 44, 20000)[:31],
		"level 0":   petInfo(77, 524, 0, 20000),
	} {
		if got, ok := ParsePetInfo(msg); !ok || got.Race != 524 || got.Level != nil || got.Cumulated != nil {
			t.Errorf("%s: got %+v %v", name, got, ok)
		}
	}
	for _, bad := range []Message{nil, petInfo(77, 524, 1, 0)[:7], petInfo(77, 0, 1, 0), petInfo(77, 524, 1, 0)[1:]} {
		if _, ok := ParsePetInfo(bad); ok {
			t.Errorf("accepted %d elements", len(bad))
		}
	}
}
