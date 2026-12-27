package app

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const petEid = ownCharacterIdBase + ownCharacterIdBlockSize

func loginPacket(account string, characters []uint64, pets ...uint64) *packet.GamePacket {
	b, h, i := packet.NewMessageElemByte, packet.NewMessageElemShort, packet.NewMessageElemInt
	q, s := packet.NewMessageElemLong, packet.NewMessageElemString
	p := opPacket(packet.OpcodeLoginR, 1, b(1), s(account), h(uint16(len(characters))))
	for _, eid := range characters {
		p.Msg = append(p.Msg, s("server"), q(eid), s("someone"), b(0), q(0), i(0), b(0), b(0), b(1), q(9))
	}
	p.Msg = append(p.Msg, h(uint16(len(pets))))
	for _, eid := range pets {
		p.Msg = append(p.Msg, s("server"), q(eid), s("SecretName"), b(0), q(0), i(500), q(9), q(0), i(0), b(0))
	}
	p.Msg = append(p.Msg, h(0), h(0), h(0), i(0))
	return p
}

func petPacket(eid uint64, race uint32) *packet.GamePacket {
	s := packet.NewMessageElemString
	return opPacket(packet.OpcodePetInfoR, 1, packet.NewMessageElemByte(1), s("server"), packet.NewMessageElemLong(eid),
		packet.NewMessageElemByte(2), s("SecretName"), s(""), s(""), packet.NewMessageElemInt(race))
}

// petLevels is the rest of a petPacket up to the two levels.
func petLevels(level uint16, cumulated uint32) []packet.IMessageElem {
	b, h, i := packet.NewMessageElemByte, packet.NewMessageElemShort, packet.NewMessageElemInt
	f := packet.NewMessageElemFloat
	return []packet.IMessageElem{b(0), h(0), b(0), h(0), i(17), f(1), f(1), f(1), f(1), i(1), i(2), i(3), b(0), i(0), b(0), i(4), i(5), i(6), f(0),
		packet.NewMessageElemString(""), b(0), b(0), h(level), i(cumulated)}
}

func lastPets(t *testing.T, p *eventPublisher) string {
	t.Helper()
	out := "none"
	for _, e := range p.pendingEvents {
		if a, ok := e.(*event.EventOwnerPets); ok {
			b, err := json.Marshal(a)
			if err != nil {
				t.Fatal(err)
			}
			if text := string(b); strings.Contains(text, "SecretName") || strings.Contains(text, fmt.Sprint(petEid)) {
				t.Errorf("a name or an EID left the backend: %s", text)
			}
			races := []uint32{}
			for _, pet := range a.Pets {
				races = append(races, pet.Race)
			}
			out = fmt.Sprint(races, a.Pets != nil)
		}
	}
	return out
}

func petsRead(p *eventPublisher) string {
	p.Lock()
	defer p.Unlock()
	b, _ := json.Marshal(p.petsReadLocked())
	return string(b)
}

func TestOwnerPets(t *testing.T) {
	p := newTestPublisher()
	a, b, stranger := ownCharacterIdBase+5, ownCharacterIdBase+6, ownCharacterIdBase+7
	check := func(when, want, read string) {
		t.Helper()
		if got := lastPets(t, p); got != want {
			t.Errorf("%s: %s, want %s", when, got, want)
		}
		if got := petsRead(p); got != read {
			t.Errorf("%s: read %s, want %s", when, got, read)
		}
	}
	p.handlePacket(loginPacket("one", []uint64{a, b}, petEid, petEid+1))
	p.handlePacket(petPacket(petEid+1, 20))
	p.setOwnerCharacter(a, "A")
	check("one is missing", "none", "null")
	p.handlePacket(petPacket(petEid+9, 99)) // not in the list
	check("a pet of nobody", "none", "null")
	p.handlePacket(petPacket(petEid, 10))
	check("complete, in the order of the list", "[10 20] true", `{"at":100}`)

	// The list is of the account: its other character has it, another account's not.
	p.setOwnerCharacter(b, "B")
	check("same account", "[10 20] true", `{"at":100}`)
	p.setOwnerCharacter(stranger, "C")
	check("another account", "[] false", "null")

	p.handlePacket(loginPacket("two", []uint64{stranger}))
	check("an account without pets", "[] true", `{"at":100}`)

	bad := loginPacket("two", []uint64{stranger}, petEid)
	bad.Msg = bad.Msg[:8]
	p.handlePacket(bad)
	check("unreadable login, the list before", "[] true", `{"at":100,"failed":true}`)

	p.handlePacket(loginPacket("two", []uint64{stranger}, petEid))
	p.handlePacket(petPacket(petEid, 0))
	check("unreadable pet, the list before", "[] true", `{"at":100,"failed":true}`)
}

func TestOwnerPetLevels(t *testing.T) {
	p := newTestPublisher()
	own := ownCharacterIdBase + 5
	p.handlePacket(loginPacket("one", []uint64{own}, petEid, petEid+1))
	leveled := petPacket(petEid, 10)
	leveled.Msg = append(leveled.Msg, petLevels(44, 20000)...)
	p.handlePacket(leveled)
	p.handlePacket(petPacket(petEid+1, 20))
	p.setOwnerCharacter(own, "A")
	p.Lock()
	b, _ := json.Marshal(p.ownerPetsLocked(1).Pets)
	p.Unlock()
	if got, want := string(b), `[{"race":10,"level":44,"cumulatedLevel":20000},{"race":20}]`; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}

func TestOwnerPetsAreNotMixedWithAReplay(t *testing.T) {
	p := newTestPublisher()
	p.ctx = t.Context()
	own := ownCharacterIdBase + 5
	p.handlePacket(loginPacket("one", []uint64{own}, petEid))
	p.handlePacket(petPacket(petEid, 10))
	p.setOwnerCharacter(own, "A")
	p.switchReader(nil, "replay", true)
	if got := petsRead(p); got != "null" {
		t.Errorf("the replay has the live pets: %s", got)
	}
	p.switchReader(nil, "live", true)
	if got := petsRead(p); got != `{"at":100}` {
		t.Errorf("the live pets did not come back: %s", got)
	}
}
