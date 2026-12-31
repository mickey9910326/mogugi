package pcaputil

import (
	"net"
	"reflect"
	"testing"
	"time"

	"github.com/gopacket/gopacket/pcap"
)

const (
	ethGUID  = "{70E5C6D5-42CC-4EBF-91F2-10307F5AD727}"
	wifiGUID = "{FC66F68F-2AA1-4A55-9B7C-798DC05972C2}"
	pppGUID  = "{11111111-2222-3333-4444-555555555555}"
)

// A PC that dials PPPoE itself: the PPP adapter holds the public IP but
// has no pcap device; the Ethernet NIC under it has only a link-local IP.
func dialUpTable() *nicTable {
	adapters := []adapterInfo{
		{friendly: "Wi-Fi 6", guid: wifiGUID, ifType: ifTypeWiFi, ips: []string{"192.168.1.20"}},
		{friendly: "乙太網路 14", guid: ethGUID, ifType: ifTypeEthernet, ips: []string{"169.254.3.4"}},
		{friendly: "寬頻連線", guid: pppGUID, ifType: ifTypePPP, ips: []string{"36.224.1.2"}},
	}
	devs := []pcap.Interface{
		{Name: `\Device\NPF_Loopback`},
		{Name: `\Device\NPF_` + wifiGUID, Addresses: []pcap.InterfaceAddress{{IP: net.ParseIP("192.168.1.20")}}},
		{Name: `\Device\NPF_` + ethGUID},
	}
	return newNicTable(adapters, devs, time.Now())
}

func TestNewNicTableFindsPPPAndCarriers(t *testing.T) {
	tbl := dialUpTable()
	if !tbl.ppp["寬頻連線"] {
		t.Fatal("PPP adapter not flagged")
	}
	if got := tbl.nicMap["Wi-Fi 6"]; got != `\Device\NPF_`+wifiGUID {
		t.Fatalf("Wi-Fi device = %q", got)
	}
	want := []string{`\Device\NPF_` + ethGUID, `\Device\NPF_` + wifiGUID}
	if !reflect.DeepEqual(tbl.pppoeNics, want) {
		t.Fatalf("pppoeNics = %v, want Ethernet first then Wi-Fi", tbl.pppoeNics)
	}
}

func TestResolveConnsMarksPPPoE(t *testing.T) {
	raw := []ClientConnection{
		{localIP: "36.224.1.2", ServerIP: "210.208.80.5", ServerPort: "11020", LocalPort: "50123", PID: 7},
		{localIP: "10.8.0.2", ServerIP: "210.208.80.6", PID: 7}, // VPN IP no adapter owns
	}
	conns, unmatched := resolveConns(raw, dialUpTable())
	if len(conns) != 1 || !conns[0].PPPoE || conns[0].FriendlyName != "寬頻連線" {
		t.Fatalf("conns = %+v", conns)
	}
	if len(unmatched) != 1 || unmatched[0].localIP != "10.8.0.2" {
		t.Fatalf("unmatched = %+v", unmatched)
	}
}

func TestPPPoEFilters(t *testing.T) {
	conns := []ClientConnection{{ServerIP: "210.208.80.5", ServerPort: "11020", PPPoE: true}}
	if got, want := FilterForConns(conns), "pppoes and tcp and (src net 210.208.80.0/24)"; got != want {
		t.Fatalf("FilterForConns = %q, want %q", got, want)
	}
	conns[0].PPPoE = false
	if got, want := FilterForConns(conns), "tcp and (src net 210.208.80.0/24)"; got != want {
		t.Fatalf("FilterForConns = %q, want %q", got, want)
	}

	saved := current
	defer func() { current = saved }()
	ApplyConnectionFilter(ClientConnection{ServerIP: "210.208.80.5", PPPoE: true})
	if got, want := CurrentFilter(), "pppoes and tcp and host 210.208.80.5"; got != want {
		t.Fatalf("CurrentFilter = %q, want %q", got, want)
	}
}

func TestCandidateNicsPPPoE(t *testing.T) {
	nicMu.Lock()
	saved := nics
	nics = dialUpTable()
	nicMu.Unlock()
	defer func() { nicMu.Lock(); nics = saved; nicMu.Unlock() }()

	eth, wifi := `\Device\NPF_`+ethGUID, `\Device\NPF_`+wifiGUID
	if got := candidateNics(ClientConnection{NicName: wifi, PPPoE: true}); !reflect.DeepEqual(got, []string{wifi, eth}) {
		t.Fatalf("known NIC not tried first: %v", got)
	}
	if got := candidateNics(ClientConnection{NicName: "x"}); !reflect.DeepEqual(got, []string{"x"}) {
		t.Fatalf("plain conn candidates = %v", got)
	}
}
