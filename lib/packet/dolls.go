package packet

// summonKindDoll is the 0x9024 kind of a doll out of a doll bag (娃娃背包).
const summonKindDoll = 6

// ParseDollSummon reads a 0x9024 of a doll: its entity id and the item EID of
// its bag. A bag with several dolls sends one packet for each.
func ParseDollSummon(msg Message) (doll, bag uint64, ok bool) {
	if len(msg) < 3 || msg[0].Type() != MessageElemTypeLong || msg[1].Type() != MessageElemTypeByte ||
		msg[2].Type() != MessageElemTypeLong || msg[1].Data().(uint8) != summonKindDoll {
		return 0, 0, false
	}
	return msg[0].Data().(uint64), msg[2].Data().(uint64), true
}
