package packet

import (
	"bytes"
	"encoding/binary"
	"net"
	"testing"

	"github.com/gopacket/gopacket"
	"github.com/gopacket/gopacket/layers"
)

func buildIPv4TCP(t *testing.T, payload []byte) []byte {
	t.Helper()
	ip := &layers.IPv4{Version: 4, TTL: 64, Protocol: layers.IPProtocolTCP,
		SrcIP: net.IPv4(203, 0, 113, 7), DstIP: net.IPv4(198, 51, 100, 9)}
	tcp := &layers.TCP{SrcPort: 11020, DstPort: 50123, Seq: 1000, ACK: true, PSH: true}
	if err := tcp.SetNetworkLayerForChecksum(ip); err != nil {
		t.Fatal(err)
	}
	buf := gopacket.NewSerializeBuffer()
	opts := gopacket.SerializeOptions{FixLengths: true, ComputeChecksums: true}
	if err := gopacket.SerializeLayers(buf, opts, ip, tcp, gopacket.Payload(payload)); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func wrapPPPoE(ipPkt []byte, pad int) []byte {
	b := make([]byte, 22, 22+len(ipPkt)+pad)
	b[12], b[13] = 0x88, 0x64 // EtherType PPPoE session
	b[14], b[15] = 0x11, 0x00 // ver/type, code
	binary.BigEndian.PutUint16(b[16:18], 0x1234)
	binary.BigEndian.PutUint16(b[18:20], uint16(len(ipPkt)+2))
	b[20], b[21] = 0x00, 0x21 // PPP protocol IPv4
	b = append(b, ipPkt...)
	return append(b, make([]byte, pad)...)
}

func TestPPPoEIPv4UnwrapsSessionFrame(t *testing.T) {
	want := []byte{0x01, 0x02, 0x03}
	ipPkt := buildIPv4TCP(t, want)
	frame := wrapPPPoE(ipPkt, 6)

	inner, ok := pppoeIPv4(frame)
	if !ok {
		t.Fatal("PPPoE frame not recognised")
	}
	if !bytes.Equal(inner, ipPkt) {
		t.Fatalf("inner = % x, want % x", inner, ipPkt)
	}

	ip4, tcp, pl := layers.IPv4{}, layers.TCP{}, gopacket.Payload{}
	p := gopacket.NewDecodingLayerParser(layers.LayerTypeIPv4, &ip4, &tcp, &pl)
	p.IgnoreUnsupported = true
	var got []gopacket.LayerType
	if err := p.DecodeLayers(inner, &got); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(tcp.Payload, want) || tcp.DstPort != 50123 {
		t.Fatalf("payload % x port %d", tcp.Payload, tcp.DstPort)
	}
}

func TestPPPoEIPv4RejectsOtherFrames(t *testing.T) {
	ipPkt := buildIPv4TCP(t, []byte{1})

	plain := make([]byte, 14, 14+len(ipPkt))
	plain[12], plain[13] = 0x08, 0x00
	plain = append(plain, ipPkt...)
	if _, ok := pppoeIPv4(plain); ok {
		t.Fatal("plain Ethernet IPv4 taken as PPPoE")
	}

	lcp := wrapPPPoE(ipPkt, 0)
	lcp[20], lcp[21] = 0xc0, 0x21 // PPP LCP, not IPv4
	if _, ok := pppoeIPv4(lcp); ok {
		t.Fatal("PPP LCP taken as IPv4")
	}

	if _, ok := pppoeIPv4(make([]byte, 22)); ok {
		t.Fatal("header-only frame accepted")
	}
}
