package tts

import "testing"

func TestReadable(t *testing.T) {
	for in, want := range map[string]string{
		"安全屋 8 秒":       "安全屋八秒",
		"安全屋 10 秒":      "安全屋十秒",
		"戰場的序曲 剩 30 秒":  "戰場的序曲 剩三十秒",
		"甲 安全屋 2 秒":     "甲 安全屋兩秒",
		"剩 12 秒":        "剩十二秒",
		"剩 105 秒":       "剩一百零五秒",
		"剩 1200 秒":      "剩一千二百秒",
		"剩 0 秒":         "剩零秒",
		"血量 65%":        "血量百分之六十五",
		"血量 2.5 %":      "血量二點五 %",
		"Abc123 剩 5 秒":  "Abc123 剩五秒",
		"Mogu 8 秒":      "Mogu 八秒",
		"3 Mogu":        "三 Mogu",
		"12345 007 1st": "12345 007 1st",
		"沒有數字":          "沒有數字",
		"":              "",
	} {
		if got := readable(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}

func TestFramed(t *testing.T) {
	for in, want := range map[string]string{"五": "，五。", "籠罩 五": "籠罩 五", "A": "A", "": ""} {
		if got := framed(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}
