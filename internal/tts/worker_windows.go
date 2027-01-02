package tts

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// WorkerFlag starts mogugi.exe as the process that holds a model. It ends with
// its input, so it frees the memory and never outlives mogugi.
const WorkerFlag = "--voice-worker"

const workerThreads = 2

// A text takes a second or two; a stuck one must not block the rest for good.
const makeTimeout = 2 * time.Minute

type job struct {
	Voice
	Text string `json:"text"`
	File string `json:"file"`
}

type worker struct {
	cmd  *exec.Cmd
	in   io.WriteCloser
	out  *bufio.Reader
	once sync.Once
}

func openWorker(dir, model string) (speaker, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(exe, WorkerFlag, model)
	// The library opens its files by short names from here: it cannot read a folder in Chinese.
	cmd.Dir = dir
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW | windows.BELOW_NORMAL_PRIORITY_CLASS}
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &worker{cmd: cmd, in: in, out: bufio.NewReader(out)}, nil
}

func (w *worker) make(v Voice, text, file string) error {
	b, err := json.Marshal(job{v, text, file})
	if err != nil {
		return err
	}
	late := time.AfterFunc(makeTimeout, w.Close)
	defer late.Stop()
	if _, err := w.in.Write(append(b, '\n')); err != nil {
		return errors.New("語音程式無法啟動")
	}
	line, err := w.out.ReadString('\n')
	if err != nil {
		return errors.New("語音程式意外結束")
	}
	var msg string
	if err := json.Unmarshal([]byte(line), &msg); err != nil {
		return err
	}
	if msg != "" {
		return errors.New(msg)
	}
	return nil
}

func (w *worker) Close() {
	w.once.Do(func() {
		_ = w.in.Close()
		_ = w.cmd.Process.Kill()
		go func() { _ = w.cmd.Wait() }()
	})
}

// RunWorker is the whole life of the worker process.
func RunWorker(model string, in io.Reader, out io.Writer) error {
	// Library loading and the calls into it stay on one thread.
	runtime.LockOSThread()
	e, err := loadEngine(model)
	lines := bufio.NewScanner(in)
	lines.Buffer(nil, 1<<20)
	for lines.Scan() {
		var j job
		jerr := json.Unmarshal(lines.Bytes(), &j)
		if jerr == nil {
			jerr = err
		}
		if jerr == nil {
			jerr = e.make(j)
		}
		msg := ""
		if jerr != nil {
			msg = jerr.Error()
		}
		b, _ := json.Marshal(msg)
		if _, err := out.Write(append(b, '\n')); err != nil {
			return err
		}
	}
	return lines.Err()
}

// The structs of c-api.h, v2.0.4, in its order; only the three models in use are set.
type (
	vitsConfig struct {
		model, lexicon, tokens, dataDir      *byte
		noiseScale, noiseScaleW, lengthScale float32
		dictDir                              *byte
	}
	matchaConfig struct {
		acousticModel, vocoder, lexicon, tokens, dataDir *byte
		noiseScale, lengthScale                          float32
		dictDir                                          *byte
	}
	kokoroConfig struct {
		model, voices, tokens, dataDir *byte
		lengthScale                    float32
		dictDir, lexicon, lang         *byte
	}
	kittenConfig struct {
		model, voices, tokens, dataDir *byte
		lengthScale                    float32
		lexicon                        *byte
	}
	zipvoiceConfig struct {
		tokens, encoder, decoder, vocoder, dataDir, lexicon *byte
		featScale, tShift, targetRms, guidanceScale         float32
	}
	pocketConfig struct {
		lmFlow, lmMain, encoder, decoder, textConditioner, vocabJSON, tokenScoresJSON *byte
		cacheCapacity                                                                 int32
	}
	supertonicConfig struct {
		durationPredictor, textEncoder, vectorEstimator, vocoder, ttsJSON, unicodeIndexer, voiceStyle *byte
	}
	ttsConfig struct {
		vits            vitsConfig
		threads, debug  int32
		provider        *byte
		matcha          matchaConfig
		kokoro          kokoroConfig
		kitten          kittenConfig
		zipvoice        zipvoiceConfig
		pocket          pocketConfig
		supertonic      supertonicConfig
		ruleFsts        *byte
		maxNumSentences int32
		ruleFars        *byte
		silenceScale    float32
	}
	generated struct {
		samples       *float32
		n, sampleRate int32
	}
	generation struct {
		silenceScale, speed float32
		sid                 int32
		referenceAudio      *float32
		audioLen, audioRate int32
		referenceText       *byte
		numSteps            int32
		extra               *byte
		codepoints, lens    *int32
		sentences           int32
		tokens              **byte
		tokenLens           *int32
		tokenSentences      int32
	}
)

type engine struct {
	tts            uintptr
	generate, free *windows.LazyProc
}

func cstr(s string) *byte { b, _ := windows.BytePtrFromString(s); return b }

func loadEngine(model string) (*engine, error) {
	dir, err := filepath.Abs("runtime")
	if err != nil {
		return nil, err
	}
	// Loaded first and by full path, so no other copy on this computer is taken.
	if _, err := windows.LoadLibraryEx(filepath.Join(dir, "onnxruntime.dll"), 0, windows.LOAD_WITH_ALTERED_SEARCH_PATH); err != nil {
		return nil, fmt.Errorf("語音元件無法載入：%w", err)
	}
	dll := windows.NewLazyDLL(filepath.Join(dir, "sherpa-onnx-c-api.dll"))
	create := dll.NewProc("SherpaOnnxCreateOfflineTts")
	e := &engine{generate: dll.NewProc("SherpaOnnxOfflineTtsGenerateWithConfig"), free: dll.NewProc("SherpaOnnxDestroyOfflineTtsGeneratedAudio")}
	for _, p := range []*windows.LazyProc{create, e.generate, e.free} {
		if err := p.Find(); err != nil {
			return nil, fmt.Errorf("語音元件無法載入：%w", err)
		}
	}
	d := "models/" + model + "/"
	c := ttsConfig{threads: workerThreads, provider: cstr("cpu"), maxNumSentences: 1, silenceScale: 0.2}
	switch model {
	case "kokoro":
		c.kokoro = kokoroConfig{model: cstr(d + "model.int8.onnx"), voices: cstr(d + "voices.bin"), tokens: cstr(d + "tokens.txt"),
			lengthScale: 1, lexicon: cstr(d + "lexicon-us-en.txt," + d + "lexicon-zh.txt")}
		c.ruleFsts = cstr(d + "date-zh.fst," + d + "number-zh.fst")
	case "melo":
		c.vits = vitsConfig{model: cstr(d + "model.onnx"), lexicon: cstr(d + "lexicon.txt"), tokens: cstr(d + "tokens.txt"),
			noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1}
		c.ruleFsts = cstr(d + "date.fst," + d + "number.fst")
	case "matcha":
		c.matcha = matchaConfig{acousticModel: cstr(d + "model-steps-3.onnx"), vocoder: cstr(d + "vocos.onnx"), lexicon: cstr(d + "lexicon.txt"),
			tokens: cstr(d + "tokens.txt"), noiseScale: 1, lengthScale: 1}
		c.ruleFsts = cstr(d + "date-zh.fst," + d + "number-zh.fst")
	default:
		return nil, errors.New("unknown model")
	}
	e.tts, _, _ = create.Call(uintptr(unsafe.Pointer(&c)))
	runtime.KeepAlive(&c)
	if e.tts == 0 {
		return nil, errors.New("語音模型無法載入，請刪除後重新下載")
	}
	return e, nil
}

func (e *engine) make(j job) error {
	up := 1 + float64(j.Pitch)/100
	// Raising the pitch shortens the sound, so it is spoken slower first.
	g := generation{silenceScale: 0.2, speed: float32(j.Rate / up), sid: int32(j.Sid)}
	r, _, _ := e.generate.Call(e.tts, uintptr(unsafe.Pointer(cstr(simplified(framed(readable(j.Text)))))), uintptr(unsafe.Pointer(&g)), 0, 0)
	runtime.KeepAlive(&g)
	if r == 0 {
		return errors.New("這句話無法生成")
	}
	defer e.free.Call(r)
	a := *(**generated)(unsafe.Pointer(&r))
	if a.n <= 0 || a.samples == nil {
		return errors.New("這句話無法生成")
	}
	x := raise(unsafe.Slice(a.samples, a.n), up)
	return writeWav(j.File, x, int(a.sampleRate))
}

// simplified: the word lists of the models are written in Simplified Chinese.
func simplified(s string) string {
	const lcmapSimplified = 0x02000000
	from, err := windows.UTF16FromString(s)
	if err != nil || len(from) < 2 {
		return s
	}
	to := make([]uint16, 2*len(from))
	locale, _ := windows.UTF16PtrFromString("zh-CN")
	n, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("LCMapStringEx").Call(uintptr(unsafe.Pointer(locale)), lcmapSimplified,
		uintptr(unsafe.Pointer(&from[0])), uintptr(len(from)), uintptr(unsafe.Pointer(&to[0])), uintptr(len(to)), 0, 0, 0)
	if n == 0 {
		return s
	}
	return windows.UTF16ToString(to[:n])
}

// raise plays the samples `by` times as fast.
func raise(x []float32, by float64) []float32 {
	out := make([]float32, int(float64(len(x))/by))
	for i := range out {
		p := float64(i) * by
		k := min(int(p), len(x)-1)
		f := float32(p - float64(k))
		out[i] = x[k]*(1-f) + x[min(k+1, len(x)-1)]*f
	}
	return out
}

// writeWav brings all voices to the same peak. The file appears whole or not at all.
func writeWav(file string, x []float32, rate int) error {
	peak := 0.0
	for _, v := range x {
		peak = max(peak, math.Abs(float64(v)))
	}
	if peak < 0.001 {
		return errors.New("這句話沒有聲音")
	}
	n := len(x) * 2
	b := make([]byte, 0, 44+n)
	le := binary.LittleEndian
	b = append(le.AppendUint32(append(b, "RIFF"...), uint32(36+n)), "WAVEfmt "...)
	b = le.AppendUint16(le.AppendUint16(le.AppendUint32(b, 16), 1), 1)
	b = le.AppendUint32(le.AppendUint32(b, uint32(rate)), uint32(rate*2))
	b = le.AppendUint16(le.AppendUint16(b, 2), 16)
	b = le.AppendUint32(append(b, "data"...), uint32(n))
	for _, v := range x {
		b = le.AppendUint16(b, uint16(int16(float64(v)/peak*0.85*32767)))
	}
	if err := os.WriteFile(file+".part", b, 0o644); err != nil {
		return err
	}
	return os.Rename(file+".part", file)
}
