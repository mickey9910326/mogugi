#![windows_subsystem = "windows"]

use mogugi_native::{
    model::{Model, is_boss_race},
    names::Names,
    socket::{self, Link, Shared},
    stats::{self, short_number},
};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::{Color, ComponentHandle, Model as _, ModelRc, PhysicalPosition, SharedString, Timer, TimerMode, VecModel};
use std::{collections::HashSet, fmt::Write, path::PathBuf, rc::Rc, sync::Mutex, time::Duration};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

slint::include_modules!();

const REFRESH: Duration = Duration::from_millis(100);
const MAX_TARGETS: usize = 200;
const CHART_POINTS: usize = 400;
/// The chart paths are drawn in this box and stretched to the widget.
const VIEW: (f64, f64) = (1000.0, 300.0);
const PALETTE: [u32; 12] = [
    0xff6b6b, 0x4ecdc4, 0xffd93d, 0xa78bfa, 0xf97316, 0x22d3ee, 0xf472b6, 0x34d399, 0xfb923c, 0x818cf8, 0xfbbf24, 0x6ee7b7,
];

struct Args {
    port: u16,
    gamedata: PathBuf,
    overlay: bool,
}

fn args() -> Args {
    let beside_exe = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join("gamedata")));
    let mut a = Args {
        port: 8030,
        gamedata: std::env::var_os("MOGUGI_GAMEDATA_DIR").map(PathBuf::from).or(beside_exe).unwrap_or_default(),
        overlay: true,
    };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--port" => a.port = it.next().and_then(|v| v.parse().ok()).unwrap_or(a.port),
            "--gamedata" => a.gamedata = it.next().map(PathBuf::from).unwrap_or_default(),
            "--no-overlay" => a.overlay = false,
            _ => {}
        }
    }
    a
}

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
struct Selection {
    target: u64,
    player: u64,
    seen_bosses: HashSet<u64>,
    target_ids: Vec<u64>,
    changed: bool,
}

struct Models {
    targets: Rc<VecModel<SharedString>>,
    players: Rc<VecModel<PlayerRow>>,
    skills: Rc<VecModel<SkillRow>>,
    lines: Rc<VecModel<Line>>,
    overlay: Rc<VecModel<PlayerRow>>,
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

fn update_main(ui: &MainWindow, v: &Models, s: &Shared, sel: &mut Selection, names: &Names) {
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

fn update_overlay(ui: &OverlayWindow, v: &Models, m: &Model, names: &Names) {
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

/// Lets clicks and focus pass through to the game. False until the window exists.
fn make_click_through(w: &slint::Window) -> bool {
    let handle = w.window_handle();
    let Ok(h) = handle.window_handle() else { return false };
    let RawWindowHandle::Win32(h) = h.as_raw() else { return false };
    let hwnd = h.hwnd.get() as _;
    // SAFETY: the handle belongs to a live window of this thread.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let add = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style & !(WS_EX_APPWINDOW as isize) | add as isize);
        // A layered window stays invisible until its opacity is set.
        SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED;
        SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
    }
    true
}

fn main() -> Result<(), slint::PlatformError> {
    let args = args();
    let names = Names::open(&args.gamedata);
    let shared = socket::spawn(args.port);
    let ui = MainWindow::new()?;
    let v = Models {
        targets: Default::default(),
        players: Default::default(),
        skills: Default::default(),
        lines: Default::default(),
        overlay: Default::default(),
    };
    ui.set_targets(ModelRc::from(v.targets.clone()));
    ui.set_players(ModelRc::from(v.players.clone()));
    ui.set_skills(ModelRc::from(v.skills.clone()));
    ui.set_lines(ModelRc::from(v.lines.clone()));

    let sel = Rc::new(Mutex::new(Selection::default()));
    let s = sel.clone();
    ui.on_pick_target(move |i| {
        let mut s = s.lock().unwrap();
        s.target = s.target_ids.get(i as usize).copied().unwrap_or(0);
        s.changed = true;
    });
    let s = sel.clone();
    ui.on_pick_player(move |id| {
        let mut s = s.lock().unwrap();
        s.player = id.parse().unwrap_or(0);
        s.changed = true;
    });

    let overlay = if args.overlay {
        let o = OverlayWindow::new()?;
        o.set_players(ModelRc::from(v.overlay.clone()));
        o.window().set_position(PhysicalPosition::new(40, 200));
        o.show()?;
        Some(o)
    } else {
        None
    };
    ui.window().on_close_requested(|| {
        let _ = slint::quit_event_loop();
        slint::CloseRequestResponse::HideWindow
    });

    let timer = Timer::default();
    let weak = ui.as_weak();
    let (mut main_version, mut overlay_version, mut through) = (u64::MAX, u64::MAX, false);
    timer.start(TimerMode::Repeated, REFRESH, move || {
        let Some(ui) = weak.upgrade() else { return };
        let shared = shared.lock().unwrap();
        let mut sel = sel.lock().unwrap();
        let m = &shared.model;
        if let Some(o) = &overlay {
            if !through {
                through = make_click_through(o.window());
            }
            if overlay_version != m.version {
                overlay_version = m.version;
                update_overlay(o, &v, m, &names);
            }
        }
        // A boss not seen before is selected on its own.
        if main_version != m.version {
            for e in m.entities.iter().filter(|e| is_boss_race(e.race)) {
                if sel.seen_bosses.insert(e.id) {
                    sel.target = e.id;
                }
            }
            if sel.target != 0 && m.entity(sel.target).is_none() {
                sel.target = 0;
            }
        }
        if (main_version != m.version || sel.changed) && !ui.window().is_minimized() {
            main_version = m.version;
            sel.changed = false;
            update_main(&ui, &v, &shared, &mut sel, &names);
        }
    });
    ui.show()?;
    slint::run_event_loop_until_quit()
}
