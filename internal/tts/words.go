package tts

import (
	"bufio"
	"maps"
	"os"
	"path/filepath"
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

// framed puts marks around a word of one syllable: alone, a model cuts it short.
func framed(s string) string {
	if r := []rune(strings.TrimSpace(s)); len(r) == 1 && unicode.Is(unicode.Han, r[0]) {
		return "，" + string(r) + "。"
	}
	return s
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

var word = regexp.MustCompile(`[A-Za-z]+|[^\x00-\x7f]`)

// words of a text, as the word lists of the models write them.
func words(s string) []string {
	var out []string
	for _, w := range word.FindAllString(simplified(readable(s)), -1) {
		if r, _ := utf8.DecodeRuneInString(w); unicode.IsLetter(r) {
			out = append(out, strings.ToLower(w))
		}
	}
	return out
}

// reads is whether the model can say the text; a word not in its lists is left out.
func (s *Service) reads(model, text string) bool {
	for _, w := range words(text) {
		if ok, asked := s.known[model][w]; asked && !ok {
			return false
		}
	}
	return true
}

// learn looks the new words of the lines up in the lists of the model.
func (s *Service) learn(model string, lines []Line) {
	known := s.known[model]
	fresh := map[string]bool{}
	for _, l := range lines {
		for _, w := range words(l.Text) {
			if _, asked := known[w]; !asked {
				fresh[w] = false
			}
		}
	}
	lists, _ := filepath.Glob(filepath.Join(s.modelDir(model), "lexicon*.txt"))
	if len(fresh) == 0 || len(lists) == 0 {
		return
	}
	for _, name := range lists {
		f, err := os.Open(name)
		if err != nil {
			return
		}
		for sc := bufio.NewScanner(f); sc.Scan(); {
			w, _, _ := strings.Cut(sc.Text(), " ")
			if _, asked := fresh[w]; asked {
				fresh[w] = true
			}
		}
		_ = f.Close()
	}
	if known == nil {
		known = map[string]bool{}
		s.known[model] = known
	}
	maps.Copy(known, fresh)
}
