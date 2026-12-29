//! Feeds the model from the Go server and reconnects when the link drops.

use crate::{model::Model, protocol::parse_batch};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tungstenite::{Error, Message, client::IntoClientRequest, http::HeaderValue};

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Link {
    #[default]
    Connecting,
    Up,
    /// The server refuses battle data until mogugi is activated.
    NotActivated,
}

#[derive(Default)]
pub struct Shared {
    pub model: Model,
    pub link: Link,
    pub bad_events: usize,
}

const MAX_DELAY: Duration = Duration::from_secs(30);

pub fn spawn(port: u16) -> Arc<Mutex<Shared>> {
    let shared = Arc::new(Mutex::new(Shared::default()));
    let s = shared.clone();
    std::thread::spawn(move || {
        let mut delay = Duration::from_secs(1);
        loop {
            let link = match run(port, &s, &mut delay) {
                Err(Error::Http(r)) if r.status() == 403 => Link::NotActivated,
                _ => Link::Connecting,
            };
            set_link(&s, link);
            std::thread::sleep(delay);
            delay = (delay * 2).min(MAX_DELAY);
        }
    });
    shared
}

fn set_link(s: &Mutex<Shared>, link: Link) {
    let mut s = s.lock().unwrap();
    s.link = link;
    s.model.version += 1;
}

fn run(port: u16, s: &Mutex<Shared>, delay: &mut Duration) -> Result<(), Error> {
    let mut req = format!("ws://127.0.0.1:{port}/ws?history=1").into_client_request()?;
    // The server turns away a handshake without an origin.
    let origin = HeaderValue::from_str(&format!("http://127.0.0.1:{port}")).expect("ASCII origin");
    req.headers_mut().insert("Origin", origin);
    let (mut ws, _) = tungstenite::connect(req)?;
    *delay = Duration::from_secs(1);
    // The server replays its whole history on every connection.
    s.lock().unwrap().model.reset();
    set_link(s, Link::Up);
    loop {
        if let Message::Text(text) = ws.read()? {
            // Parsed before locking, so the UI never waits for JSON.
            let mut events = Vec::new();
            let bad = parse_batch(&text, |e| events.push(e)).unwrap_or(1);
            let mut s = s.lock().unwrap();
            s.bad_events += bad;
            for e in events {
                s.model.apply(e);
            }
        }
    }
}
