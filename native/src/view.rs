//! Turns the model into what the windows show.

use crate::{Line, MainWindow, OverlayWindow, PlayerRow, SkillRow};
use mogugi_native::{
    model::{Model, is_boss_race},
    names::Names,
    socket::{Link, Shared},
    stats::{self, short_number},
};
use slint::{Color, Model as _, SharedString, VecModel};
use std::{collections::HashSet, fmt::Write, rc::Rc};

const MAX_TARGETS: usize = 200;
const CHART_POINTS: usize = 400;
/// The chart paths are drawn in this box and stretched to the widget.
const VIEW: (f64, f64) = (1000.0, 300.0);
const PALETTE: [u32; 12] = [
    0xff6b6b, 0x4ecdc4, 0xffd93d, 0xa78bfa, 0xf97316, 0x22d3ee, 0xf472b6, 0x34d399, 0xfb923c, 0x818cf8, 0xfbbf24, 0x6ee7b7,
];

/// Writes only the rows that changed, so only those are painted again.
fn sync<T: Clone + PartialEq + 'static>(model: &VecModel<T>, rows: Vec<T>) {
    let have = model.row_count();
    let want = rows.len();
    for (i, r) in rows.into_iter().enumerate() {
        if i >= have {
            model.push(r);
        } else if model.row_data(i).as_ref() != Some(&r) {
            model.set_row_data(i, r);
        }
    }
    for i in (want..have).rev() {
        model.remove(i);
    }
}

fn color(i: usize) -> Color {
    Color::from_argb_encoded(0xff00_0000 | PALETTE[i % PALETTE.len()])
}
fn or_dash(v: Option<f64>) -> SharedString {
    v.map_or("-".into(), |v| short_number(v).into())
}
fn percent(v: f64) -> SharedString {
    format!("{:.1}%", v * 100.0).into()
}
fn clock(sec: i64) -> String {
    format!("{}:{:02}", sec / 60, sec % 60)
}

fn target_name(m: &Model, names: &Names, id: u64) -> String {
    match m.entity(id) {
        Some(e) if e.race != 0 => names.race(e.race),
        _ => format!("未知目標 {id}"),
    }
}

fn path(points: &[(f64, f64)], seconds: f64, top: f64) -> SharedString {
    let mut s = String::with_capacity(points.len() * 14);
    for (i, p) in points.iter().enumerate() {
        let c = if i == 0 { 'M' } else { 'L' };
        let _ = write!(s, "{c}{:.1} {:.1}", p.0 / seconds * VIEW.0, VIEW.1 - p.1 / top * VIEW.1);
    }
    s.into()
}

#[derive(Default)]
pub struct Selection {
    pub target: u64,
    pub player: u64,
    seen_bosses: HashSet<u64>,
    pub target_ids: Vec<u64>,
    pub changed: bool,
}

impl Selection {
    /// Selects a boss not seen before; a target that is gone falls back to all.
    pub fn follow(&mut self, m: &Model) {
        for e in m.entities.iter().filter(|e| is_boss_race(e.race)) {
            if self.seen_bosses.insert(e.id) {
                self.target = e.id;
            }
        }
        if self.target != 0 && m.entity(self.target).is_none() {
            self.target = 0;
        }
    }
}

#[derive(Default)]
pub struct Models {
    pub targets: Rc<VecModel<SharedString>>,
    pub players: Rc<VecModel<PlayerRow>>,
    pub skills: Rc<VecModel<SkillRow>>,
    pub lines: Rc<VecModel<Line>>,
    pub overlay: Rc<VecModel<PlayerRow>>,
}

fn status_text(s: &Shared) -> &'static str {
    match (s.link, s.model.capture) {
        (Link::Connecting, _) => "正在連線到 mogugi 後端…",
        (Link::NotActivated, _) => "mogugi 尚未啟用，請先用正式版登入啟用。",
        (Link::Up, Some((_, true))) => "擷取中",
        (Link::Up, Some((false, _))) => "找不到遊戲",
        (Link::Up, _) => "已連線",
    }
}

fn player_rows(m: &Model, f: &stats::Fight, selected: u64) -> Vec<PlayerRow> {
    let me = f.span.map_or(m.owner, |s| stats::owner_at(m, s.0));
    f.players
        .iter()
        .enumerate()
        .map(|(i, p)| PlayerRow {
            id: p.id.to_string().into(),
            name: m.entity(p.id).map_or("", |e| &e.name).into(),
            color: color(i),
            total: short_number(p.total).into(),
            share: p.share as f32,
            share_text: percent(p.share),
            dps: short_number(p.dps).into(),
            active_dps: or_dash(p.active_dps),
            selected: p.id == selected,
            me: p.id == me,
        })
        .collect()
}

fn boss_text(f: &stats::Fight) -> (f32, SharedString) {
    let Some(b) = &f.boss else { return (0.0, "".into()) };
    if b.dead {
        return (0.0, "已擊倒".into());
    }
    match b.pct {
        Some(p) => (p as f32 / 100.0, format!("{p:.1}%　{} / {}", short_number(b.life), short_number(b.max_life)).into()),
        None => (0.0, short_number(b.life).into()),
    }
}

pub fn update_main(ui: &MainWindow, v: &Models, s: &Shared, sel: &mut Selection, names: &Names) {
    let m = &s.model;
    ui.set_status(status_text(s).into());
    let mut list = stats::targets(m);
    // Bosses stay listed however little damage they took.
    let mut n = 0;
    list.retain(|t| {
        n += 1;
        n <= MAX_TARGETS || t.0 == sel.target || m.entity(t.0).is_some_and(|e| is_boss_race(e.race))
    });
    let labels = list
        .iter()
        .map(|&(id, total)| {
            let total = short_number(total);
            if id == 0 { format!("全部目標（傷害 {total}）") } else { format!("{}（傷害 {total}）", target_name(m, names, id)) }.into()
        })
        .collect::<Vec<SharedString>>();
    sel.target_ids = list.iter().map(|t| t.0).collect();
    let picked = sel.target_ids.iter().position(|&t| t == sel.target).unwrap_or(0);
    ui.set_target_label(labels[picked].clone());
    sync(&v.targets, labels);
    ui.set_target_index(picked as i32);

    let (f, series) = stats::fight_and_series(m, sel.target, Some(CHART_POINTS));
    if !f.players.iter().any(|p| p.id == sel.player) {
        sel.player = f.players.first().map_or(0, |p| p.id);
    }
    sync(&v.players, player_rows(m, &f, sel.player));
    let player = f.players.iter().find(|p| p.id == sel.player);
    let skills = player.map_or(vec![], |p| {
        p.skills
            .iter()
            .map(|k| SkillRow {
                name: names.skill(k.id).into(),
                count: k.count.to_string().into(),
                crit: if k.count > 0 { percent(k.crits as f64 / k.count as f64) } else { "-".into() },
                max: short_number(k.max).into(),
                total: short_number(k.damage).into(),
                dps: short_number(k.dps).into(),
                active_dps: or_dash(k.active_dps),
                share: percent(k.share),
            })
            .collect()
    });
    sync(&v.skills, skills);

    let seconds = f.span.map_or(0, |s| s.1 - s.0);
    let top = series.iter().flat_map(|s| &s.points).map(|p| p.1).fold(0.0, f64::max);
    let lines = if seconds > 0 && top > 0.0 {
        series
            .iter()
            .enumerate()
            .map(|(i, s)| Line {
                color: if i == 0 { Color::from_rgb_u8(0x7d, 0x83, 0x8e) } else { color(i - 1) },
                commands: path(&s.points, seconds as f64, top),
            })
            .collect()
    } else {
        vec![]
    };
    sync(&v.lines, lines);
    ui.set_chart_top(if top > 0.0 { short_number(top / stats::WINDOW_SEC).into() } else { "".into() });
    ui.set_chart_end(clock(seconds).into());
    ui.set_fight(if seconds > 0 { format!("{}　隊伍 DPS {}", clock(seconds), short_number(f.party_dps)).into() } else { "".into() });
    let (hp, text) = boss_text(&f);
    ui.set_boss_hp(hp);
    ui.set_boss_text(text);
}

pub fn update_overlay(ui: &OverlayWindow, v: &Models, m: &Model, names: &Names) {
    let boss = stats::latest_boss(m).unwrap_or(0);
    let f = stats::fight(m, boss);
    let mut head = String::new();
    if boss != 0 {
        head = target_name(m, names, boss);
        if let Some(p) = f.boss.as_ref().and_then(|b| b.pct) {
            let _ = write!(head, " {p:.1}%");
        }
    }
    if let Some((a, b)) = f.span {
        let _ = write!(head, "　{}　隊伍 {}", clock(b - a), short_number(f.party_dps));
    }
    ui.set_head(head.trim().into());
    let mut rows = player_rows(m, &f, 0);
    rows.truncate(8);
    sync(&v.overlay, rows);
}
