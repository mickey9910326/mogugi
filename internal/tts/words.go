package tts

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

var number = regexp.MustCompile(` *([0-9]+)(?:\.([0-9]+))?(%?) *`)

// readable writes the numbers of a sentence in Chinese and joins them to the
// words around: a model may say a digit twice after a space, or not at all.
func readable(s string) string {
	var b strings.Builder
	done := 0
	for _, m := range number.FindAllStringSubmatchIndex(s, -1) {
		before, _ := utf8.DecodeLastRuneInString(s[:m[2]])
		after, _ := utf8.DecodeRuneInString(s[max(m[3], m[5], m[7]):])
		whole := s[m[2]:m[3]]
		// Part of a name such as Abc123, or not a count.
		if latin(before) || latin(after) || len(whole) > 4 || (len(whole) > 1 && whole[0] == '0') {
			continue
		}
		next, _ := utf8.DecodeRuneInString(s[m[1]:])
		n := count(whole)
		if n == "二" && m[4] < 0 && m[6] == m[7] && strings.ContainsRune("秒次個层層", next) {
			n = "兩"
		}
		if m[4] >= 0 {
			n += "點"
			for _, d := range s[m[4]:m[5]] {
				n += digits[d-'0']
			}
		}
		if m[6] < m[7] {
			n = "百分之" + n
		}
		b.WriteString(s[done:m[0]])
		// A space stays where the other side is no Chinese word.
		if prev, _ := utf8.DecodeLastRuneInString(s[:m[0]]); m[0] > 0 && m[0] < m[2] && !unicode.Is(unicode.Han, prev) {
			b.WriteByte(' ')
		}
		b.WriteString(n)
		if end := max(m[3], m[5], m[7]); end < m[1] && m[1] < len(s) && !unicode.Is(unicode.Han, next) {
			b.WriteByte(' ')
		}
		done = m[1]
	}
	return b.String() + s[done:]
}

func latin(r rune) bool { return r < utf8.RuneSelf && (unicode.IsLetter(r) || r == '_') }

var digits = [...]string{"零", "一", "二", "三", "四", "五", "六", "七", "八", "九"}

// count: at most four digits.
func count(s string) string {
	units := [...]string{"", "十", "百", "千"}
	out, zero := "", false
	for i, d := range s {
		if d == '0' {
			zero = true
			continue
		}
		if zero && out != "" {
			out += "零"
		}
		zero = false
		out += digits[d-'0'] + units[len(s)-1-i]
	}
	if out == "" {
		return "零"
	}
	if strings.HasPrefix(out, "一十") {
		return strings.TrimPrefix(out, "一")
	}
	return out
}
