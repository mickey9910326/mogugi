//! Compares this crate with the web UI's own modules on the same event log.
//! The expected numbers come from front/scripts/nativeParity.test.ts.

use mogugi_native::{model::Model, protocol::parse_event, stats};
use serde_json::Value;
use std::path::{Path, PathBuf};

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0)
}

fn opt(v: &Value) -> Option<f64> {
    v.as_f64()
}

fn check(log: &Path, golden: &Path) {
    let mut m = Model::default();
    for line in std::fs::read_to_string(log).unwrap().lines().filter(|l| !l.trim().is_empty()) {
        if let Some(e) = parse_event(line).unwrap_or_else(|e| panic!("{e}: {line}")) {
            m.apply(e);
        }
    }
    let g: Value = serde_json::from_str(&std::fs::read_to_string(golden).unwrap()).unwrap();
    let id = |v: &Value| v["id"].as_str().unwrap().parse::<u64>().unwrap_or(0);

    let targets = stats::targets(&m);
    let want = g["targets"].as_array().unwrap();
    assert_eq!(targets.len(), want.len(), "target count");
    for (t, w) in targets.iter().zip(want) {
        assert_eq!(t.0, id(w));
        assert_eq!(t.1, w["total"].as_f64().unwrap(), "damage on target {}", t.0);
    }
    assert_eq!(stats::latest_boss(&m).unwrap_or(0), id(&g["latestBoss"]), "latest boss");

    let mut players = 0;
    for case in g["fights"].as_array().unwrap() {
        let target = id(case);
        let (f, series) = stats::fight_and_series(&m, target, Some(1_000_000));
        let rows = case["players"].as_array().unwrap();
        let got: Vec<u64> = f.players.iter().map(|p| p.id).collect();
        let want: Vec<u64> = rows.iter().map(id).collect();
        assert_eq!(got, want, "players on target {target}");
        assert!(close(f.party_dps, case["partyDps"].as_f64().unwrap()), "party DPS on {target}");
        for (p, w) in f.players.iter().zip(rows) {
            let at = format!("player {} on target {target}", p.id);
            players += 1;
            assert_eq!(p.total, w["total"].as_f64().unwrap(), "damage of {at}");
            assert!(close(p.dps, w["dps"].as_f64().unwrap()), "DPS of {at}");
            assert!(close(p.share, w["share"].as_f64().unwrap()), "share of {at}");
            assert_eq!(p.active_sec.map(|s| s as f64), opt(&w["activeSec"]), "active seconds of {at}");
            assert!(close(p.active_dps.unwrap_or(-1.0), opt(&w["activeDps"]).unwrap_or(-1.0)), "active DPS of {at}");
            let skills = w["skills"].as_array().unwrap();
            assert_eq!(p.skills.len(), skills.len(), "skill count of {at}");
            for (s, w) in p.skills.iter().zip(skills) {
                let at = format!("skill {} of {at}", s.id);
                assert_eq!(s.id as u64, w["id"].as_u64().unwrap(), "{at}");
                assert_eq!(s.damage, w["damage"].as_f64().unwrap(), "damage of {at}");
                assert_eq!((s.count as u64, s.crits as u64), (w["count"].as_u64().unwrap(), w["crits"].as_u64().unwrap()), "hits of {at}");
                assert!(close(s.dps, w["dps"].as_f64().unwrap()), "DPS of {at}");
                assert!(close(s.share, w["share"].as_f64().unwrap()), "share of {at}");
                assert!(close(s.active_dps.unwrap_or(-1.0), opt(&w["activeDps"]).unwrap_or(-1.0)), "active DPS of {at}");
            }
        }
        match (&f.boss, case["boss"].as_object()) {
            (None, None) => {}
            (Some(b), Some(w)) => {
                assert!(close(b.life, w["life"].as_f64().unwrap()), "boss life on {target}");
                assert_eq!((b.pct, b.dead), (opt(&w["hpPct"]), w["dead"].as_bool().unwrap()), "boss state on {target}");
            }
            (a, b) => panic!("boss on {target}: {a:?} against {b:?}"),
        }
        for w in case["series"].as_array().unwrap() {
            let s = series.iter().find(|s| s.id == id(w)).expect("a line per player");
            let points = w["points"].as_array().unwrap();
            assert_eq!(s.points.len(), points.len(), "points of line {} on {target}", s.id);
            for (p, w) in s.points.iter().zip(points) {
                assert_eq!(p.0 * 1000.0, w[0].as_f64().unwrap());
                // A running sum of large hits leaves a little rounding noise.
                assert!((p.1 - w[1].as_f64().unwrap()).abs() < 0.01, "line {} at {}s on {target}", s.id, p.0);
            }
        }
    }
    eprintln!("{}: {} hits, {} targets, {players} player rows match", log.display(), m.hits.len(), targets.len());
}

#[test]
fn matches_the_web_ui_on_the_small_log() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    check(&dir.join("small.ndjson"), &dir.join("small.golden.json"));
}

/// Real recordings never enter the repo; point MOGUGI_PARITY_LOG at one.
#[test]
fn matches_the_web_ui_on_a_recording() {
    let Ok(log) = std::env::var("MOGUGI_PARITY_LOG") else {
        eprintln!("skipped: MOGUGI_PARITY_LOG is not set");
        return;
    };
    let log = PathBuf::from(log);
    check(&log, &log.with_extension("golden.json"));
}
