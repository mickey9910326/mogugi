//! Spoken alerts through the voices of Windows.

use serde::Serialize;
use std::sync::{
    Mutex,
    mpsc::{Receiver, Sender, channel},
};
use windows::{
    Win32::{Media::Speech::*, System::Com::*},
    core::{HSTRING, PCWSTR, PWSTR, Result, w},
};
use windows_sys::Win32::Globalization::LCIDToLocaleName;

pub struct Say {
    pub text: String,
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
}

enum Order {
    Say(Say),
    Stop,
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

/// Ends the current text and drops the waiting ones.
pub fn stop() {
    if SPEAKER.lock().unwrap().is_some() {
        order(Order::Stop);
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
                let lang = t.OpenKey(w!("Attributes")).and_then(|a| a.GetStringValue(w!("Language"))).map(take).unwrap_or_default();
                if !out.iter().any(|o| o.0.name == name) {
                    out.push((Voice { name, lang: locale(&lang) }, t));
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
        let mut waiting = std::collections::VecDeque::new();
        loop {
            let next = match waiting.pop_front() {
                Some(s) => Order::Say(s),
                None => match orders.recv() {
                    Ok(o) => o,
                    Err(_) => return Ok(()),
                },
            };
            let Order::Say(s) = next else { continue };
            if let Err(e) = say(&voice, &tokens, &s) {
                eprintln!("speech: {e}");
            } else {
                // SAFETY: as above.
                while unsafe { voice.WaitUntilDone(50) }.is_ok() && !unsafe { finished(&voice) } {
                    match orders.try_recv() {
                        Ok(Order::Say(s)) => waiting.push_back(s),
                        Ok(Order::Stop) => {
                            waiting.clear();
                            let _ = unsafe { voice.Speak(PCWSTR::null(), SPF_PURGEBEFORESPEAK.0 as u32, None) };
                        }
                        Err(_) => {}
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
        voice.Speak(&HSTRING::from(&s.text), (SPF_ASYNC.0 | SPF_IS_NOT_XML.0) as u32, None)
    }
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

    #[test]
    fn silent_text_ends() {
        let (tx, rx) = channel();
        speak(Say { text: "一".into(), voice: String::new(), rate: 3.0, volume: 0.0, done: Box::new(move || { let _ = tx.send(()); }) });
        rx.recv_timeout(std::time::Duration::from_secs(20)).expect("spoken or failed");
        for v in voices() {
            println!("{} {}", v.name, v.lang);
        }
    }
}
