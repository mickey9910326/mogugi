//! Starts both scripts of the UI against a backend that knows nothing yet. A browser
//! feature that the interpreter lacks, or a broken bundle, fails here.

use mogugi_native::engine::{Engine, Out, Setup};
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    sync::mpsc::{Receiver, RecvTimeoutError, channel},
    time::{Duration, Instant},
};

/// Answers every request with an empty object.
fn backend() -> u16 {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for mut s in l.incoming().flatten() {
            let mut head = BufReader::new(s.try_clone().unwrap()).lines().map_while(Result::ok);
            while head.next().is_some_and(|l| !l.is_empty()) {}
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        }
    });
    port
}

fn start(role: &'static str, script: &'static str) -> (Engine, Receiver<String>) {
    let (tx, rx) = channel();
    let engine = Engine::start(Setup { role, script, port: backend(), gamedata: Default::default() }, move |o| {
        if let Out::View(channel, _) = o {
            let _ = tx.send(channel);
        }
    });
    (engine, rx)
}

fn expect_views(rx: &Receiver<String>, names: &[&str]) {
    let mut missing = names.to_vec();
    let end = Instant::now() + Duration::from_secs(20);
    while !missing.is_empty() {
        let got = rx.recv_timeout(end.saturating_duration_since(Instant::now()));
        let got = got.unwrap_or_else(|e| panic!("{e}; still waiting for {missing:?}"));
        missing.retain(|n| *n != got);
    }
}

/// The engine drops its sender when its thread ends.
fn expect_end(rx: &Receiver<String>) {
    let end = Instant::now() + Duration::from_secs(10);
    loop {
        match rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
            Ok(_) => {}
            Err(RecvTimeoutError::Disconnected) => return,
            Err(e) => panic!("the engine goes on: {e}"),
        }
    }
}

#[test]
fn the_main_script_starts_and_stops() {
    let (engine, rx) = start("main", include_str!("../gen/main.js"));
    expect_views(&rx, &["app", "toasts", "import", "license", "update"]);
    engine.stop();
    expect_end(&rx);
}

#[test]
fn the_overlay_script_starts_and_stops() {
    let (engine, rx) = start("overlay", include_str!("../gen/overlay.js"));
    engine.message2("stage", "1920", "1080");
    expect_views(&rx, &["overlay.windows"]);
    engine.stop();
    expect_end(&rx);
}
