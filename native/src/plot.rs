//! Turns the packed numbers of a chart view into path commands and axis marks.
//! It runs again on every zoom step, so the scripts need not send anything new.

use crate::{Plot, Tick};
use slint::{ModelRc, SharedString, VecModel};
use std::fmt::Write;

pub fn wire(p: &Plot) {
    p.on_line(|s, w, h, from, to, top| line(&s, Area { w, h, from, to }, top).into());
    p.on_bars(|s, pairs, w, h, from, to| bars(&s, pairs, Area { w, h, from, to }).into());
    p.on_marks(|s, w, h, from, to| marks(&s, Area { w, h, from, to }).into());
    p.on_dashes(|s, w, y, from, to| dashes(&s, y, Area { w, h: 0.0, from, to }).into());
    p.on_clock(|w, from, to| clock(Area { w, h: 0.0, from, to }));
    p.on_ruler(|s, w, from, to| ruler(&s, Area { w, h: 0.0, from, to }));
}

#[derive(Clone, Copy)]
struct Area {
    w: f32,
    h: f32,
    from: f32,
    to: f32,
}

impl Area {
    fn x(&self, v: f32) -> f32 {
        (v - self.from) / (self.to - self.from).max(1.0) * self.w
    }
}

fn numbers(s: &str) -> impl Iterator<Item = f32> {
    s.split_ascii_whitespace().filter_map(|n| n.parse().ok())
}

fn pairs(s: &str) -> Vec<(f32, f32)> {
    let mut it = numbers(s);
    std::iter::from_fn(|| Some((it.next()?, it.next()?))).collect()
}

fn line(s: &str, a: Area, top: f32) -> String {
    let points = pairs(s);
    // One point beyond each edge, so the line runs to the border.
    let first = points.partition_point(|p| p.0 < a.from).saturating_sub(1);
    let last = (points.partition_point(|p| p.0 <= a.to) + 1).min(points.len());
    let at = |p: &(f32, f32)| (a.x(p.0), a.h - p.1 / top.max(1.0) * a.h);
    let seen: Vec<_> = points[first..last].iter().map(at).collect();
    let mut out = String::with_capacity(seen.len() * 14);
    for (i, p) in seen.iter().enumerate() {
        // Cut at the border: the renderer never returns from a line that ends a million pixels away.
        let inner = if p.0 < 0.0 { seen.get(i + 1) } else { i.checked_sub(1).map(|k| &seen[k]) };
        let x = p.0.clamp(0.0, a.w);
        let y = match inner {
            Some(q) if x != p.0 && q.0 != p.0 => p.1 + (q.1 - p.1) * (x - p.0) / (q.0 - p.0),
            _ => p.1,
        };
        let _ = write!(out, "{}{x:.1} {y:.1}", if i == 0 { 'M' } else { 'L' });
    }
    out
}

fn bars(s: &str, as_pairs: bool, a: Area) -> String {
    let points = pairs(s);
    let mut out = String::new();
    let mut add = |x0: f32, x1: f32| {
        let (x0, x1) = (a.x(x0).max(0.0), a.x(x1).min(a.w));
        if x1 > x0 {
            let _ = write!(out, "M{x0:.1} 0L{x1:.1} 0L{x1:.1} {h:.1}L{x0:.1} {h:.1}Z", h = a.h);
        }
    };
    if as_pairs {
        points.iter().for_each(|p| add(p.0, p.1));
        return out;
    }
    let mut on = None;
    for (x, v) in &points {
        match (on, *v > 0.0) {
            (None, true) => on = Some(*x),
            (Some(from), false) => {
                add(from, *x);
                on = None;
            }
            _ => {}
        }
    }
    if let (Some(from), Some(last)) = (on, points.last()) {
        add(from, last.0);
    }
    out
}

fn dashes(s: &str, y: f32, a: Area) -> String {
    let mut out = String::new();
    for (from, to) in pairs(s) {
        let (mut x, end) = (a.x(from).max(0.0), a.x(to).min(a.w));
        while x < end {
            let _ = write!(out, "M{x:.1} {y:.1}L{:.1} {y:.1}", (x + 3.0).min(end));
            x += 6.0;
        }
    }
    out
}

fn marks(s: &str, a: Area) -> String {
    let mut out = String::new();
    for x in numbers(s).map(|v| a.x(v)).filter(|x| (0.0..=a.w).contains(x)) {
        let _ = write!(out, "M{x:.1} 0L{x:.1} {:.1}", a.h);
    }
    out
}

fn list(t: Vec<Tick>) -> ModelRc<Tick> {
    ModelRc::new(VecModel::from(t))
}

fn mm_ss(ms: f32) -> SharedString {
    let s = (ms / 1000.0).max(0.0) as i32;
    slint::format!("{}:{:02}", s / 60, s % 60)
}

const STEPS_SEC: [f32; 12] = [1.0, 2.0, 5.0, 10.0, 15.0, 30.0, 60.0, 120.0, 300.0, 600.0, 1800.0, 3600.0];

fn clock(a: Area) -> ModelRc<Tick> {
    let room = (a.w / 70.0).max(1.0);
    let span = (a.to - a.from) / 1000.0;
    let step = STEPS_SEC.iter().copied().find(|s| span / s <= room).unwrap_or(7200.0) * 1000.0;
    let mut at = (a.from / step).ceil() * step;
    let mut out = Vec::new();
    while at <= a.to && out.len() < 200 {
        out.push(Tick { x: a.x(at), text: mm_ss(at), big: false });
        at += step;
    }
    list(out)
}

/// Quarter marks get their number first, the others where it still fits.
fn ruler(s: &str, a: Area) -> ModelRc<Tick> {
    const GAP: f32 = 30.0;
    let mut out: Vec<Tick> = pairs(s)
        .into_iter()
        .map(|(ms, pct)| (a.x(ms), pct as i32))
        .filter(|m| (0.0..=a.w).contains(&m.0))
        .map(|(x, pct)| Tick { x, text: slint::format!("{pct}"), big: pct % 25 == 0 })
        .collect();
    let mut placed: Vec<f32> = Vec::new();
    for big in [true, false] {
        for t in out.iter_mut().filter(|t| t.big == big) {
            if placed.iter().any(|p| (p - t.x).abs() < GAP) {
                t.text = "".into();
            } else {
                placed.push(t.x);
            }
        }
    }
    list(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use slint::Model;

    const A: Area = Area { w: 100.0, h: 10.0, from: 1000.0, to: 2000.0 };

    #[test]
    fn a_line_is_cut_at_the_edges() {
        assert_eq!(line("0 0 500 5 1500 10 2500 0 3000 0", A, 10.0), "M0.0 2.5L50.0 0.0L100.0 5.0");
        assert_eq!(line("500 0 2500 10", A, 10.0), "M0.0 7.5L100.0 2.5");
        assert_eq!(line("", A, 10.0), "");
    }

    /// A new target sends its range, still empty, before its lines.
    #[test]
    fn an_empty_range_keeps_old_lines_inside() {
        for to in [0.0, 1.0] {
            let a = Area { w: 1271.0, h: 178.0, from: 0.0, to };
            assert_eq!(line("0 0 1000 178 2000 0", a, 178.0), "M0.0 178.0L1271.0 177.8");
        }
    }

    #[test]
    fn switches_become_boxes_within_the_view() {
        assert_eq!(bars("0 1 1500 0 1800 1 5000 1", false, A), "M0.0 0L50.0 0L50.0 10.0L0.0 10.0ZM80.0 0L100.0 0L100.0 10.0L80.0 10.0Z");
        assert_eq!(bars("1100 1200", true, A), "M10.0 0L20.0 0L20.0 10.0L10.0 10.0Z");
    }

    #[test]
    fn dashes_stay_within_their_gap() {
        assert_eq!(dashes("1100 1200", 5.0, A), "M10.0 5.0L13.0 5.0M16.0 5.0L19.0 5.0");
        assert_eq!(dashes("0 1020", 5.0, A), "M0.0 5.0L2.0 5.0");
    }

    #[test]
    fn quarter_marks_keep_their_number() {
        let t: Vec<_> = ruler("1100 80 1200 75 1900 70", A).iter().map(|t| t.text.to_string()).collect();
        assert_eq!(t, ["", "75", "70"]);
    }

    #[test]
    fn the_clock_has_round_steps() {
        let t: Vec<_> = clock(Area { w: 300.0, h: 0.0, from: 3000.0, to: 200_000.0 }).iter().map(|t| t.text.to_string()).collect();
        assert_eq!(t, ["1:00", "2:00", "3:00"]);
    }
}
