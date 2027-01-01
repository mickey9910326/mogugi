//! Runs the shared TypeScript logic (front/src/native) in a small JavaScript
//! engine on its own thread, so a long computation never stalls a window.

use base64_lite as b64;
use rquickjs::{CatchResultExt, Context, Ctx, Function, Object, Runtime};
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use std::{
    cell::RefCell,
    collections::HashMap,
    io::{Read, Write},
    path::PathBuf,
    rc::Rc,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
        mpsc::{Receiver, RecvTimeoutError, Sender, channel},
    },
    time::Duration,
};
use tungstenite::{Message, client::IntoClientRequest, http::HeaderValue};

/// One message for the scripts: `__on(kind, a, b)`.
struct Msg(&'static str, String, String);

/// The kind of the message that ends the engine; the scripts never see it.
const STOP: &str = "stop";

/// The scripts' sockets by id. Their threads follow the flags, also once the engine is gone.
#[derive(Default)]
struct Sockets(HashMap<u32, Arc<AtomicBool>>);

impl Drop for Sockets {
    fn drop(&mut self) {
        self.0.values().for_each(|closed| closed.store(true, Ordering::Relaxed));
    }
}

/// Tells this engine's speech from the others'; dropping it ends what it still says.
struct Speaker(u32);

impl Speaker {
    fn new() -> Speaker {
        static NEXT: AtomicU32 = AtomicU32::new(1);
        Speaker(NEXT.fetch_add(1, Ordering::Relaxed))
    }
}

impl Drop for Speaker {
    fn drop(&mut self) {
        crate::speech::stop(self.0);
    }
}

/// What the scripts send out.
pub enum Out {
    /// The newest state of a view.
    View(String, String),
    /// A one-off event.
    Event(String, String),
}

#[derive(Clone)]
pub struct Engine {
    tx: Sender<Msg>,
}

pub struct Setup {
    pub role: &'static str,
    pub script: &'static str,
    pub port: u16,
    pub gamedata: PathBuf,
}

impl Engine {
    /// `out` runs on the engine's thread and must only hand the message over.
    pub fn start(setup: Setup, out: impl Fn(Out) + 'static + Send) -> Engine {
        let (tx, rx) = channel();
        let t = tx.clone();
        std::thread::Builder::new()
            .name(format!("engine-{}", setup.role))
            .stack_size(4 << 20)
            .spawn(move || run(setup, t, rx, Rc::new(out)))
            .expect("start the engine thread");
        Engine { tx }
    }

    /// Runs the action `name` with `arg` as JSON.
    pub fn call(&self, name: &str, arg: impl serde::Serialize) {
        let json = serde_json::to_string(&arg).expect("actions are plain data");
        let _ = self.tx.send(Msg("action", name.into(), json));
    }

    /// Like `call`, with `json` ready; empty means no argument.
    pub fn call_raw(&self, name: &str, json: &str) {
        let _ = self.tx.send(Msg("action", name.into(), json.into()));
    }

    /// Delivers a message the scripts handle with onHost.
    pub fn message(&self, kind: &'static str, a: &str) {
        let _ = self.tx.send(Msg(kind, a.into(), String::new()));
    }

    /// The same with a second text.
    pub fn message2(&self, kind: &'static str, a: &str, b: &str) {
        let _ = self.tx.send(Msg(kind, a.into(), b.into()));
    }

    /// Ends the scripts and their thread; anything sent later is dropped.
    pub fn stop(&self) {
        let _ = self.tx.send(Msg(STOP, String::new(), String::new()));
    }

    /// Delivers a desktop event; `json` may be empty.
    pub fn event(&self, name: &str, json: &str) {
        let _ = self.tx.send(Msg("event", name.into(), json.into()));
    }
}

fn run(s: Setup, tx: Sender<Msg>, rx: Receiver<Msg>, out: Rc<dyn Fn(Out)>) {
    let role = s.role;
    let speaker = Speaker::new();
    let owner = speaker.0;
    let rt = Runtime::new_with_alloc(crate::pages::Pages).expect("create the script runtime");
    rt.set_max_stack_size(3 << 20);
    // The handler of a rejected promise may be added right after it, but only
    // our own mistakes stay unhandled, and those must reach the log.
    rt.set_host_promise_rejection_tracker(Some(Box::new(move |_, _, reason, handled| {
        if !handled {
            let text = reason.as_exception().map_or_else(|| format!("{reason:?}"), |e| e.to_string());
            eprintln!("{role}: unhandled rejection: {text}");
        }
    })));
    let ctx = Context::full(&rt).expect("create the script context");
    let started = ctx.with(|c| {
        let r = install(&c, &s, owner, tx, out).and_then(|()| c.eval::<(), _>(s.script));
        r.catch(&c).map_err(|e| eprintln!("{role}: {e}")).is_ok()
    });
    // Without its script a window would stay empty for good; see the panic hook in main.
    assert!(started, "the {role} script did not start");
    loop {
        // Stops at each job that throws; the rejection handler above has logged it.
        ctx.with(|c| while c.drain_jobs().is_err() {});
        let wait: f64 = ctx.with(|c| c.globals().get::<_, Function>("__next").and_then(|f| f.call(())).unwrap_or(-1.0));
        let msg = if wait < 0.0 {
            rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
        } else {
            rx.recv_timeout(Duration::from_millis(wait as u64))
        };
        let Msg(kind, a, b) = match msg {
            Ok(m) => m,
            Err(RecvTimeoutError::Timeout) => Msg("timer", String::new(), String::new()),
            Err(RecvTimeoutError::Disconnected) => return,
        };
        if kind == STOP {
            return;
        }
        ctx.with(|c| {
            let r = c.globals().get::<_, Function>("__on").and_then(|f| f.call::<_, ()>((kind, a, b)));
            if let Err(e) = r.catch(&c) {
                eprintln!("{role}: {e}");
            }
        });
    }
}

fn throw(c: &Ctx, e: impl std::fmt::Display) -> rquickjs::Error {
    rquickjs::Exception::throw_message(c, &e.to_string())
}

fn install<'a>(c: &Ctx<'a>, s: &Setup, owner: u32, tx: Sender<Msg>, out: Rc<dyn Fn(Out)>) -> rquickjs::Result<()> {
    let host = Object::new(c.clone())?;
    let port = s.port;
    host.set("role", s.role)?;
    host.set("port", port)?;
    let o = out.clone();
    host.set("send", Function::new(c.clone(), move |ch: String, json: String| o(Out::View(ch, json)))?)?;
    host.set("emit", Function::new(c.clone(), move |name: String, json: String| out(Out::Event(name, json)))?)?;
    let role = s.role;
    host.set("log", Function::new(c.clone(), move |level: String, text: String| eprintln!("{role} {level}: {text}"))?)?;

    let t = tx.clone();
    let http = move |id: u32, method: String, path: String, headers: String, body: String| {
        let t = t.clone();
        std::thread::spawn(move || {
            let (status, text) = request(port, &method, &path, &headers, &body).unwrap_or_else(|e| (0, e.to_string()));
            let _ = t.send(Msg("http", id.to_string(), format!("{status}\n{text}")));
        });
    };
    host.set("http", Function::new(c.clone(), http)?)?;

    let t = tx.clone();
    // Only the overlay's alerts are timely; another window just lets a text be heard.
    let preview = s.role != "overlay";
    let speak = move |id: u32, text: String, voice: String, rate: f64, volume: f64, sound: String| {
        let t = t.clone();
        let done = Box::new(move || drop(t.send(Msg("spoken", id.to_string(), String::new()))));
        crate::speech::speak(crate::speech::Say { owner, preview, text, sound, voice, rate, volume, done });
    };
    host.set("speak", Function::new(c.clone(), speak)?)?;
    host.set("speakStop", Function::new(c.clone(), move || crate::speech::stop(owner))?)?;
    host.set("voices", Function::new(c.clone(), || serde_json::to_string(&crate::speech::voices()).unwrap_or_default())?)?;
    host.set("fonts", Function::new(c.clone(), || serde_json::to_string(&crate::fonts::chinese()).unwrap_or_default())?)?;
    host.set("textWidth", Function::new(c.clone(), |t: String, bold: bool, mono: bool| crate::text::width(&t, bold, mono))?)?;
    host.set("figureDrop", Function::new(c.clone(), crate::text::figure_drop)?)?;

    let open: Rc<RefCell<Sockets>> = Default::default();
    let o = open.clone();
    let ws_open = move |id: u32, url: String| {
        let closed = Arc::new(AtomicBool::new(false));
        o.borrow_mut().0.insert(id, closed.clone());
        let t = tx.clone();
        std::thread::spawn(move || {
            if let Err(e) = follow_socket(port, &url, &closed, |kind, text| t.send(Msg(kind, id.to_string(), text)).is_ok()) {
                eprintln!("socket {url}: {e}");
            }
            let _ = t.send(Msg("wsClosed", id.to_string(), String::new()));
        });
    };
    host.set("wsOpen", Function::new(c.clone(), ws_open)?)?;
    let ws_close = move |id: u32| {
        if let Some(closed) = open.borrow_mut().0.remove(&id) {
            closed.store(true, Ordering::Relaxed);
        }
    };
    host.set("wsClose", Function::new(c.clone(), ws_close)?)?;

    let db: RefCell<Option<Connection>> = RefCell::new(None);
    let file = s.gamedata.join("mabi_tw.sqlite");
    let sql = move |c: Ctx<'a>, sql: String, params: String| {
        let mut db = db.borrow_mut();
        if db.is_none() {
            *db = Some(open_db(&file).map_err(|e| throw(&c, e))?);
        }
        query(db.as_ref().expect("opened above"), &sql, &params).map_err(|e| throw(&c, e))
    };
    host.set("sql", Function::new(c.clone(), sql)?)?;
    host.set("compare", Function::new(c.clone(), |a: String, b: String| compare(&a, &b))?)?;
    host.set("deflate", Function::new(c.clone(), |c: Ctx<'a>, data: String| {
        let raw = b64::decode(&data).ok_or_else(|| throw(&c, "invalid base64"))?;
        let mut w = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        w.write_all(&raw).and_then(|()| w.finish()).map(|v| b64::encode(&v)).map_err(|e| throw(&c, e))
    })?)?;
    host.set("inflate", Function::new(c.clone(), |c: Ctx<'a>, data: String, max: u32| {
        let raw = b64::decode(&data).ok_or_else(|| throw(&c, "invalid base64"))?;
        let mut v = Vec::new();
        flate2::read::DeflateDecoder::new(&raw[..]).take(max as u64 + 1).read_to_end(&mut v).map_err(|e| throw(&c, e))?;
        if v.len() > max as usize { Err(throw(&c, "tooBig")) } else { Ok(b64::encode(&v)) }
    })?)?;
    c.globals().set("__host", host)
}

/// Tells the server this is the window: browsers are turned away while the web page is off.
const UI_HEADER: &str = "x-mogugi-ui";

/// The server turns away requests without an origin.
fn origin(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

fn request(port: u16, method: &str, path: &str, headers: &str, body: &str) -> Result<(u16, String), Box<dyn std::error::Error>> {
    let mut b = ureq::http::Request::builder().method(method).uri(format!("{}{path}", origin(port))).header("Origin", origin(port)).header(UI_HEADER, "1");
    for (k, v) in serde_json::from_str::<HashMap<String, String>>(headers)? {
        b = b.header(k, v);
    }
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).allow_non_standard_methods(true).build().into();
    let mut r = agent.run(b.body(body.to_owned())?)?;
    let status = r.status().as_u16();
    // Battle records can pass ureq's default limit of 10 MB.
    let text = r.body_mut().with_config().limit(1 << 30).read_to_vec()?;
    Ok((status, String::from_utf8_lossy(&text).into_owned()))
}

fn follow_socket(
    port: u16,
    url: &str,
    closed: &AtomicBool,
    send: impl Fn(&'static str, String) -> bool,
) -> Result<(), tungstenite::Error> {
    let mut req = url.into_client_request()?;
    req.headers_mut().insert("Origin", HeaderValue::from_str(&origin(port)).expect("ASCII origin"));
    req.headers_mut().insert(UI_HEADER, HeaderValue::from_static("1"));
    let (mut ws, _) = tungstenite::connect(req)?;
    if let tungstenite::stream::MaybeTlsStream::Plain(s) = ws.get_ref() {
        // A closed socket is noticed at the next event or timeout.
        s.set_read_timeout(Some(Duration::from_secs(1)))?;
    }
    send("wsOpen", String::new());
    loop {
        match ws.read() {
            _ if closed.load(Ordering::Relaxed) => return ws.close(None).or(Ok(())),
            Ok(Message::Text(t)) => {
                if !send("wsText", t.to_string()) {
                    return Ok(());
                }
            }
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => return Err(e),
        }
    }
}

fn open_db(file: &std::path::Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    db.pragma_update(None, "cache_size", -256)?;
    Ok(db)
}

fn query(db: &Connection, sql: &str, params: &str) -> Result<String, Box<dyn std::error::Error>> {
    use serde_json::Value;
    let params: Vec<Value> = serde_json::from_str(params)?;
    let params = params.iter().map(|v| match v {
        Value::Number(n) if n.is_i64() => rusqlite::types::Value::Integer(n.as_i64().unwrap_or(0)),
        Value::Number(n) => rusqlite::types::Value::Real(n.as_f64().unwrap_or(0.0)),
        Value::String(s) => rusqlite::types::Value::Text(s.clone()),
        Value::Bool(b) => rusqlite::types::Value::Integer(*b as i64),
        _ => rusqlite::types::Value::Null,
    });
    let mut st = db.prepare_cached(sql)?;
    let names: Vec<String> = st.column_names().map(|n| serde_json::to_string(n).expect("a string")).collect();
    let mut rows = st.query(rusqlite::params_from_iter(params))?;
    // Written directly: a table of 40,000 rows as JSON values would take tens of MB.
    let mut out = String::from("[");
    while let Some(r) = rows.next()? {
        out.push_str(if out.len() > 1 { ",{" } else { "{" });
        for (i, n) in names.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(n);
            out.push(':');
            match r.get_ref(i)? {
                ValueRef::Null | ValueRef::Blob(_) => out.push_str("null"),
                ValueRef::Integer(v) => out.push_str(&v.to_string()),
                ValueRef::Real(v) => out.push_str(&serde_json::to_string(&v)?),
                ValueRef::Text(t) => out.push_str(&serde_json::to_string(&String::from_utf8_lossy(t))?),
            }
        }
        out.push('}');
    }
    out.push(']');
    Ok(out)
}

/// The order Windows sorts Traditional Chinese in (stroke count), like the web UI.
fn compare(a: &str, b: &str) -> i32 {
    use windows_sys::Win32::Globalization::{CompareStringEx, LINGUISTIC_IGNORECASE};
    let wide = |s: &str| s.encode_utf16().collect::<Vec<u16>>();
    let (a, b, locale) = (wide(a), wide(b), wide("zh-TW\0"));
    // SAFETY: the pointers and lengths describe the live vectors above.
    let order = |flags| unsafe {
        CompareStringEx(locale.as_ptr(), flags, a.as_ptr(), a.len() as i32, b.as_ptr(), b.len() as i32, std::ptr::null(), std::ptr::null(), 0)
    } - 2;
    match order(LINGUISTIC_IGNORECASE) {
        0 => order(0),
        o => o,
    }
}

/// Keeps the newest value of each view until the window's thread takes it.
#[derive(Default)]
pub struct Mailbox {
    waiting: Mutex<(Vec<Out>, bool)>,
}

impl Mailbox {
    /// True when the receiver has to be woken.
    pub fn put(&self, m: Out) -> bool {
        let mut w = self.waiting.lock().unwrap();
        if let Out::View(ch, json) = &m
            && let Some(Out::View(_, old)) = w.0.iter_mut().find(|o| matches!(o, Out::View(c, _) if c == ch))
        {
            old.clone_from(json);
        } else {
            w.0.push(m);
        }
        !std::mem::replace(&mut w.1, true)
    }

    pub fn take(&self) -> Vec<Out> {
        let mut w = self.waiting.lock().unwrap();
        w.1 = false;
        std::mem::take(&mut w.0)
    }
}

mod base64_lite {
    const CHARS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    pub fn encode(data: &[u8]) -> String {
        let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
        for c in data.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            for i in 0..4 {
                s.push(if i <= c.len() { CHARS[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
            }
        }
        s
    }

    pub fn decode(s: &str) -> Option<Vec<u8>> {
        let mut out = Vec::with_capacity(s.len() / 4 * 3);
        let (mut n, mut bits) = (0u32, 0);
        for b in s.trim_end_matches('=').bytes() {
            n = n << 6 | CHARS.iter().position(|&c| c == b)? as u32;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push((n >> bits) as u8);
            }
        }
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_round_trips() {
        for n in 0..40u8 {
            let v: Vec<u8> = (0..n).map(|i| i.wrapping_mul(37)).collect();
            assert_eq!(b64::decode(&b64::encode(&v)), Some(v));
        }
        assert_eq!(b64::encode(b"mogugi!"), "bW9ndWdpIQ==");
        assert_eq!(b64::decode("a*bc"), None);
    }

    #[test]
    fn texts_sort_by_strokes() {
        assert_eq!(compare("一", "龍"), -1);
        assert_eq!(compare("abc", "ABD"), -1);
        assert_eq!(compare("裝", "裝"), 0);
    }

    #[test]
    fn a_mailbox_keeps_the_newest_view_and_every_event() {
        let m = Mailbox::default();
        assert!(m.put(Out::View("a".into(), "1".into())));
        assert!(!m.put(Out::Event("e".into(), "1".into())));
        m.put(Out::Event("e".into(), "2".into()));
        m.put(Out::View("a".into(), "2".into()));
        let got: Vec<String> = m.take().iter().map(|o| match o { Out::View(a, b) | Out::Event(a, b) => format!("{a}{b}") }).collect();
        assert_eq!(got, ["a2", "e1", "e2"]);
        assert!(m.put(Out::View("a".into(), "3".into())));
    }
}
