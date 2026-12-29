//! Runs the fight statistics in the UI's interpreter and compares them with what
//! Node got from the same code (front/scripts/nativeParity.test.ts).

use mogugi_native::engine::{Engine, Out, Setup};
use serde_json::Value;
use std::{path::Path, sync::mpsc::channel, time::Duration};

fn same(got: &Value, want: &Value, at: &str) {
    match (got, want) {
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len(), "length of {at}");
            a.iter().zip(b).enumerate().for_each(|(i, (a, b))| same(a, b, &format!("{at}[{i}]")));
        }
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(a.keys().collect::<Vec<_>>(), b.keys().collect::<Vec<_>>(), "keys of {at}");
            a.iter().for_each(|(k, v)| same(v, &b[k], &format!("{at}.{k}")));
        }
        (Value::Number(a), Value::Number(b)) => assert_eq!(a.as_f64(), b.as_f64(), "{at}"),
        _ => assert_eq!(got, want, "{at}"),
    }
}

fn check(log: &Path, golden: &Path) {
    let (tx, rx) = channel();
    let setup = Setup { role: "parity", script: include_str!("../gen/parity.js"), port: 0, gamedata: Default::default() };
    let engine = Engine::start(setup, move |o| {
        if let Out::View(_, json) = o {
            let _ = tx.send(json);
        }
    });
    engine.message("parity", &std::fs::read_to_string(log).unwrap());
    let got = rx.recv_timeout(Duration::from_secs(300)).expect("an answer of the script");
    let want = std::fs::read_to_string(golden).unwrap();
    same(&serde_json::from_str(&got).unwrap(), &serde_json::from_str(&want).unwrap(), "");
}

#[test]
fn small_log() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    check(&dir.join("small.ndjson"), &dir.join("small.golden.json"));
}

/// MOGUGI_PARITY_LOG names a local recording whose numbers the vitest run wrote beside it.
#[test]
fn a_local_recording() {
    if let Some(log) = std::env::var_os("MOGUGI_PARITY_LOG").map(std::path::PathBuf::from) {
        check(&log, &log.with_extension("golden.json"));
    }
}
