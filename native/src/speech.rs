//! Spoken alerts through the voices of Windows.

use serde::Serialize;
use std::{
    collections::VecDeque,
    path::Path,
    sync::{
        Mutex,
        mpsc::{Receiver, Sender, channel},
    },
};
use windows::{
    Win32::{Media::Audio::WAVEFORMATEX, Media::Speech::*, System::Com::*, UI::Shell::SHCreateMemStream},
    core::{GUID, HSTRING, PCWSTR, PWSTR, Result, w},
};
use windows_sys::Win32::Globalization::LCIDToLocaleName;

pub struct Say {
    /// Who asked; `stop` ends only its texts.
    pub owner: u32,
    /// Gives way to an alert, which must not wait behind a long file.
    pub preview: bool,
    pub text: String,
    /// Absolute path of a .wav played instead of the text; empty means none.
    pub sound: String,
    /// A name of `voices`; empty takes the default of Windows.
    pub voice: String,
    /// 1 is the normal speed.
    pub rate: f64,
    /// 0..1
    pub volume: f64,
    /// Runs when it was spoken, failed or was stopped.
    pub done: Box<dyn Fn() + Send>,
}

#[derive(Clone, Serialize)]
pub struct Voice {
    name: String,
    lang: String,
    /// "Female", "Male" or empty.
    gender: String,
}

enum Order {
    Say(Say),
    Stop(u32),
}

static SPEAKER: Mutex<Option<Sender<Order>>> = Mutex::new(None);

fn order(o: Order) {
    let mut s = SPEAKER.lock().unwrap();
    let tx = s.get_or_insert_with(|| {
        let (tx, rx) = channel();
        std::thread::spawn(move || {
            if let Err(e) = run(&rx) {
                eprintln!("speech: {e}");
            }
            // Without a voice every text counts as spoken.
            while let Ok(o) = rx.recv() {
                if let Order::Say(s) = o {
                    (s.done)();
                }
            }
        });
        tx
    });
    let _ = tx.send(o);
}

pub fn speak(s: Say) {
    order(Order::Say(s));
}

/// Ends the owner's current text and drops its waiting ones; their `done` still runs.
pub fn stop(owner: u32) {
    if SPEAKER.lock().unwrap().is_some() {
        order(Order::Stop(owner));
    }
}

/// Takes the owner's texts out of the queue; the others keep their order.
fn drop_owner(waiting: &mut VecDeque<Say>, owner: u32) -> VecDeque<Say> {
    let (dropped, kept): (VecDeque<_>, VecDeque<_>) = std::mem::take(waiting).into_iter().partition(|s| s.owner == owner);
    *waiting = kept;
    dropped
}

/// True when the text being spoken has to end too.
fn obey(o: Order, waiting: &mut VecDeque<Say>, current: Option<&Say>) -> bool {
    match o {
        Order::Say(s) => {
            let gives_way = !s.preview && current.is_some_and(|c| c.preview);
            waiting.push_back(s);
            gives_way
        }
        Order::Stop(owner) => {
            drop_owner(waiting, owner).iter().for_each(|s| (s.done)());
            current.is_some_and(|c| c.owner == owner)
        }
    }
}

pub fn voices() -> Vec<Voice> {
    let list = || with_com(|| Ok(tokens()?.into_iter().map(|t| t.0).collect::<Vec<_>>()));
    std::thread::spawn(list).join().ok().and_then(|r| r.ok()).unwrap_or_default()
}

fn with_com<T>(f: impl FnOnce() -> Result<T>) -> Result<T> {
    // SAFETY: called once per thread, and every COM object of `f` is gone before the end.
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
    let r = f();
    unsafe { CoUninitialize() };
    r
}

/// SAPI allocates the texts it returns.
fn take(p: PWSTR) -> String {
    // SAFETY: a text of SAPI ends with a zero and belongs to the caller.
    unsafe {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0.cast()));
        s
    }
}

/// The newer voices are kept apart from the old ones; both can speak through SAPI.
fn tokens() -> Result<Vec<(Voice, ISpObjectToken)>> {
    let mut out: Vec<(Voice, ISpObjectToken)> = Vec::new();
    for place in [w!(r"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices"), w!(r"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech\Voices")] {
        // SAFETY: plain COM calls on objects this function owns.
        unsafe {
            let category: ISpObjectTokenCategory = CoCreateInstance(&SpObjectTokenCategory, None, CLSCTX_ALL)?;
            if category.SetId(place, false).is_err() {
                continue;
            }
            let Ok(list) = category.EnumTokens(PCWSTR::null(), PCWSTR::null()) else { continue };
            loop {
                let mut token = None;
                if list.Next(1, &mut token, None).is_err() {
                    break;
                }
                let Some(t) = token else { break };
                let Ok(name) = t.GetStringValue(PCWSTR::null()).map(take) else { continue };
                let about = t.OpenKey(w!("Attributes"));
                let attribute = |key: PCWSTR| about.as_ref().ok().and_then(|a| a.GetStringValue(key).ok()).map(take).unwrap_or_default();
                if !out.iter().any(|o| o.0.name == name) {
                    out.push((Voice { name, lang: locale(&attribute(w!("Language"))), gender: attribute(w!("Gender")) }, t));
                }
            }
        }
    }
    Ok(out)
}

/// "404" (or "404;9") → "zh-TW"
fn locale(hex: &str) -> String {
    let Ok(id) = u32::from_str_radix(hex.split(';').next().unwrap_or(""), 16) else { return String::new() };
    let mut name = [0u16; 85];
    // SAFETY: the buffer is passed with its size.
    let n = unsafe { LCIDToLocaleName(id, name.as_mut_ptr(), name.len() as i32, 0) };
    String::from_utf16_lossy(&name[..(n - 1).max(0) as usize])
}

fn run(orders: &Receiver<Order>) -> Result<()> {
    with_com(|| {
        // SAFETY: plain COM calls on objects of this thread.
        let voice: ISpVoice = unsafe { CoCreateInstance(&SpVoice, None, CLSCTX_ALL)? };
        let tokens = tokens()?;
        let mut waiting = VecDeque::new();
        loop {
            if waiting.is_empty() {
                let Ok(o) = orders.recv() else { return Ok(()) };
                obey(o, &mut waiting, None);
            }
            // A stop that already came must not let its owner's next text start.
            while let Ok(o) = orders.try_recv() {
                obey(o, &mut waiting, None);
            }
            let Some(s) = waiting.pop_front() else { continue };
            if let Err(e) = say(&voice, &tokens, &s) {
                eprintln!("speech: {e}");
            } else {
                // SAFETY: as above.
                while unsafe { voice.WaitUntilDone(50) }.is_ok() && !unsafe { finished(&voice) } {
                    while let Ok(o) = orders.try_recv() {
                        if obey(o, &mut waiting, Some(&s)) {
                            let _ = unsafe { voice.Speak(PCWSTR::null(), SPF_PURGEBEFORESPEAK.0 as u32, None) };
                        }
                    }
                }
            }
            (s.done)();
        }
    })
}

unsafe fn finished(voice: &ISpVoice) -> bool {
    let mut st = SPVOICESTATUS::default();
    // SAFETY: SAPI only fills the structure.
    unsafe { voice.GetStatus(&mut st, std::ptr::null_mut()) }.is_err() || st.dwRunningState & SPRS_DONE.0 as u32 != 0
}

fn say(voice: &ISpVoice, tokens: &[(Voice, ISpObjectToken)], s: &Say) -> Result<()> {
    let token = tokens.iter().find(|t| t.0.name == s.voice).map(|t| &t.1);
    // SAFETY: as in `run`; the text outlives the call, which copies it.
    unsafe {
        voice.SetVoice(token)?;
        // -10..10 stands for a third to three times the speed.
        voice.SetRate((s.rate.max(0.1).ln() / 3f64.ln() * 10.0).round().clamp(-10.0, 10.0) as i32)?;
        voice.SetVolume((s.volume * 100.0).round().clamp(0.0, 100.0) as u16)?;
        if !s.sound.is_empty() {
            match play(voice, &s.sound, s.volume) {
                Ok(true) => return Ok(()),
                Ok(false) => eprintln!("speech: cannot play {}", s.sound),
                Err(e) => eprintln!("speech: {}: {e}", s.sound),
            }
        }
        voice.Speak(&HSTRING::from(&s.text), (SPF_ASYNC.0 | SPF_IS_NOT_XML.0) as u32, None)
    }
}

/// The samples of a plain 8 or 16 bit file.
struct Pcm {
    format: WAVEFORMATEX,
    data: Vec<u8>,
}

enum Wave {
    Pcm(Pcm),
    /// A .wav of another kind, which only SAPI can read.
    Other,
}

/// The settings page refuses larger files too.
pub const MAX_WAV: u64 = 10 * 1024 * 1024;

/// None when the file is missing, too large or no .wav.
fn load(path: &str) -> Option<Wave> {
    if !Path::new(path).extension().is_some_and(|e| e.eq_ignore_ascii_case("wav")) {
        return None;
    }
    // A 32-bit process: a huge file must not be read whole.
    if std::fs::metadata(path).ok()?.len() > MAX_WAV {
        return None;
    }
    parse(&std::fs::read(path).ok()?)
}

fn parse(file: &[u8]) -> Option<Wave> {
    if file.get(..4)? != b"RIFF" || file.get(8..12)? != b"WAVE" {
        return None;
    }
    let (mut at, mut format, mut data) = (12, None, None);
    while let Some(head) = file.get(at..at + 8) {
        let len = u32::from_le_bytes(head[4..].try_into().ok()?) as usize;
        // A file cut short still plays what it has.
        let body = &file[at + 8..(at + 8).saturating_add(len).min(file.len())];
        match &head[..4] {
            b"fmt " => format = Some(body),
            b"data" => data = Some(body),
            _ => {}
        }
        at = (at + 8).saturating_add(len).saturating_add(len & 1);
    }
    let (f, data) = (format?, data?);
    let word = |i: usize| f.get(i..i + 2).map(|b| u16::from_le_bytes([b[0], b[1]]));
    let (tag, channels, bits) = (word(0)?, word(2)?, word(14)?);
    let rate = u32::from_le_bytes(f.get(4..8)?.try_into().ok()?);
    if tag != 1 || !matches!(bits, 8 | 16) || channels == 0 || rate == 0 {
        return Some(Wave::Other);
    }
    let align = channels.checked_mul(bits / 8)?;
    let format = WAVEFORMATEX {
        wFormatTag: 1,
        nChannels: channels,
        nSamplesPerSec: rate,
        nAvgBytesPerSec: rate.checked_mul(align.into())?,
        nBlockAlign: align,
        wBitsPerSample: bits,
        cbSize: 0,
    };
    Some(Wave::Pcm(Pcm { format, data: data[..data.len() - data.len() % align as usize].to_vec() }))
}

/// SAPI's volume leaves recorded sound as it is, so the samples are scaled here.
fn scale(data: &mut [u8], bits: u16, volume: f64) {
    let volume = volume.clamp(0.0, 1.0);
    if bits == 8 {
        // Unsigned, with silence at 128.
        data.iter_mut().for_each(|b| *b = (128.0 + (f64::from(*b) - 128.0) * volume).round() as u8);
    } else {
        for b in data.as_chunks_mut::<2>().0 {
            let v = (f64::from(i16::from_le_bytes(*b)) * volume).round() as i16;
            *b = v.to_le_bytes();
        }
    }
}

/// Starts the file on the voice; false when the text has to be spoken instead.
fn play(voice: &ISpVoice, path: &str, volume: f64) -> Result<bool> {
    // What `SetBaseStream` takes for a format given as WAVEFORMATEX.
    const SPDFID_WAVEFORMATEX: GUID = GUID::from_u128(0xc31adbae_527f_4ff5_a230_f62bb61ff70c);
    let Some(wave) = load(path) else { return Ok(false) };
    // SAFETY: as in `run`; SAPI keeps the stream while it plays, and copies the path.
    unsafe {
        match wave {
            Wave::Pcm(mut pcm) => {
                scale(&mut pcm.data, pcm.format.wBitsPerSample, volume);
                let Some(memory) = SHCreateMemStream(Some(&pcm.data)) else { return Ok(false) };
                let stream: ISpStream = CoCreateInstance(&SpStream, None, CLSCTX_ALL)?;
                stream.SetBaseStream(&memory, &SPDFID_WAVEFORMATEX, &pcm.format)?;
                voice.SpeakStream(&stream, SPF_ASYNC.0 as u32, None)?;
            }
            // It cannot be made quieter, so only silence is obeyed.
            Wave::Other if volume <= 0.0 => {}
            Wave::Other => voice.Speak(&HSTRING::from(path), (SPF_ASYNC.0 | SPF_IS_FILENAME.0) as u32, None)?,
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_have_names() {
        assert_eq!(locale("404"), "zh-TW");
        assert_eq!(locale("409;9"), "en-US");
        assert_eq!(locale(""), "");
    }

    /// Silent, and its `done` sends `name`.
    fn say(owner: u32, name: &'static str, sound: &str, tx: &Sender<&'static str>) -> Say {
        let tx = tx.clone();
        let done = Box::new(move || {
            let _ = tx.send(name);
        });
        Say { owner, preview: false, text: "一二三四五".into(), sound: sound.into(), voice: String::new(), rate: 1.0, volume: 0.0, done }
    }

    fn next(rx: &Receiver<&'static str>) -> &'static str {
        rx.recv_timeout(std::time::Duration::from_secs(30)).expect("spoken, failed or stopped")
    }

    /// A tenth of a second of a tone, in the temp folder.
    fn tone(name: &str, bits: u16) -> std::path::PathBuf {
        let data: Vec<u8> = (0..800).flat_map(|i| if bits == 8 { vec![128 + (i % 20) as u8] } else { ((i % 20) as i16 * 500).to_le_bytes().to_vec() }).collect();
        let mut f = b"RIFF".to_vec();
        f.extend((36 + data.len() as u32).to_le_bytes());
        f.extend(b"WAVEfmt ");
        f.extend(16u32.to_le_bytes());
        for v in [1u16, 1] {
            f.extend(v.to_le_bytes());
        }
        f.extend(8000u32.to_le_bytes());
        f.extend((8000 * u32::from(bits / 8)).to_le_bytes());
        for v in [bits / 8, bits] {
            f.extend(v.to_le_bytes());
        }
        f.extend(b"data");
        f.extend((data.len() as u32).to_le_bytes());
        f.extend(data);
        let path = std::env::temp_dir().join(format!("mogugi-{}-{name}.wav", std::process::id()));
        std::fs::write(&path, f).unwrap();
        path
    }

    #[test]
    fn a_stop_takes_only_its_owner_out_of_the_queue() {
        let (tx, rx) = channel();
        let mut waiting: VecDeque<Say> = [(1, "a"), (2, "b"), (1, "c"), (2, "d")].map(|(o, n)| say(o, n, "", &tx)).into();
        let now = say(1, "now", "", &tx);
        assert!(!obey(Order::Stop(2), &mut waiting, Some(&now)));
        assert_eq!(rx.try_iter().collect::<Vec<_>>(), ["b", "d"]);
        assert_eq!(waiting.iter().map(|s| s.owner).collect::<Vec<_>>(), [1, 1]);
        assert!(obey(Order::Stop(1), &mut waiting, Some(&now)));
        assert_eq!(rx.try_iter().collect::<Vec<_>>(), ["a", "c"]);
        assert!(waiting.is_empty());
    }

    #[test]
    fn only_a_preview_gives_way_to_an_alert() {
        let (tx, _rx) = channel();
        let make = |preview| Say { preview, ..say(1, "x", "", &tx) };
        let ends = |new, current| obey(Order::Say(make(new)), &mut VecDeque::new(), Some(&make(current)));
        assert!(ends(false, true));
        assert!(!ends(false, false) && !ends(true, true) && !ends(true, false));
    }

    #[test]
    fn a_preview_stop_leaves_the_other_owner() {
        let (tx, rx) = channel();
        speak(say(11, "a1", "", &tx));
        speak(say(11, "a2", "", &tx));
        speak(say(12, "b1", "", &tx));
        speak(say(12, "b2", "", &tx));
        stop(12);
        let mut got = [next(&rx), next(&rx), next(&rx), next(&rx)];
        let at = |n| got.iter().position(|g| *g == n).unwrap();
        assert!(at("a1") < at("a2"));
        got.sort();
        assert_eq!(got, ["a1", "a2", "b1", "b2"]);
    }

    #[test]
    fn files_that_cannot_play_are_left_to_the_voice() {
        let text = std::env::temp_dir().join(format!("mogugi-{}-text.wav", std::process::id()));
        std::fs::write(&text, "not a sound").unwrap();
        assert!(load(r"C:\no\such.wav").is_none());
        assert!(load(text.to_str().unwrap()).is_none());
        assert!(load(concat!(env!("CARGO_MANIFEST_DIR"), r"\Cargo.toml")).is_none());
        let (tx, rx) = channel();
        speak(say(21, "missing", r"C:\no\such.wav", &tx));
        assert_eq!(next(&rx), "missing");
        let _ = std::fs::remove_file(text);
    }

    #[test]
    fn samples_follow_the_volume() {
        let mut wide = [1000i16.to_le_bytes(), (-1000i16).to_le_bytes()].concat();
        scale(&mut wide, 16, 0.5);
        assert_eq!(wide, [500i16.to_le_bytes(), (-500i16).to_le_bytes()].concat());
        let mut narrow = [128, 228, 28];
        scale(&mut narrow, 8, 0.5);
        assert_eq!(narrow, [128, 178, 78]);
        scale(&mut narrow, 8, 0.0);
        assert_eq!(narrow, [128, 128, 128]);
    }

    /// Silent: volume 0 makes every sample silence.
    #[test]
    fn a_wav_plays_to_its_end() {
        for bits in [8, 16] {
            let path = tone(&format!("tone{bits}"), bits);
            let Some(Wave::Pcm(pcm)) = load(path.to_str().unwrap()) else { panic!("plain PCM") };
            assert_eq!(pcm.data.len(), 800 * usize::from(bits / 8));
            // Not through `speak`, which would hide a failure behind the text.
            with_com(|| {
                // SAFETY: plain COM calls on an object of this thread.
                let voice: ISpVoice = unsafe { CoCreateInstance(&SpVoice, None, CLSCTX_ALL)? };
                assert!(play(&voice, path.to_str().unwrap(), 0.0)?);
                unsafe { voice.WaitUntilDone(10_000)? };
                assert!(unsafe { finished(&voice) });
                Ok(())
            })
            .expect("SAPI takes the samples");
            let _ = std::fs::remove_file(path);
        }
    }

    #[test]
    fn silent_text_ends() {
        let (tx, rx) = channel();
        speak(say(31, "text", "", &tx));
        assert_eq!(next(&rx), "text");
        for v in voices() {
            println!("{} {} {}", v.name, v.lang, v.gender);
        }
    }
}
