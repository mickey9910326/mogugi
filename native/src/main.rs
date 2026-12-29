#![windows_subsystem = "windows"]

mod view;
mod win;

use mogugi_native::{names::Names, socket};
use slint::{ComponentHandle, ModelRc, PhysicalPosition, Timer, TimerMode, Weak};
use std::{cell::RefCell, io::BufRead, path::PathBuf, rc::Rc, time::Duration};
use view::{Models, Selection, update_main, update_overlay};

slint::include_modules!();

const REFRESH: Duration = Duration::from_millis(100);

struct Args {
    port: u16,
    gamedata: PathBuf,
    /// Started by the backend, which sends commands on stdin.
    child: bool,
}

fn args() -> Args {
    let beside_exe = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join("gamedata")));
    let mut a = Args {
        port: 8030,
        gamedata: std::env::var_os("MOGUGI_GAMEDATA_DIR").map(PathBuf::from).or(beside_exe).unwrap_or_default(),
        child: false,
    };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--port" => a.port = it.next().and_then(|v| v.parse().ok()).unwrap_or(a.port),
            "--child" => a.child = true,
            "--gamedata" => a.gamedata = it.next().map(PathBuf::from).unwrap_or_default(),
            _ => {}
        }
    }
    a
}

fn show_main(ui: &MainWindow) {
    let _ = ui.show();
    ui.window().set_minimized(false);
    win::bring_to_front(ui.window());
}

/// Follows the backend's commands; its end closes stdin and with it the UI.
fn listen_to_backend(tray: Weak<Tray>) {
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            let run = match line.as_str() {
                "show" => Tray::invoke_show_main,
                "toggle-overlay" => Tray::invoke_toggle_overlay,
                "toggle-lock" => Tray::invoke_toggle_lock,
                _ => continue,
            };
            let _ = tray.upgrade_in_event_loop(move |t| run(&t));
        }
        let _ = slint::quit_event_loop();
    });
}

fn main() -> Result<(), slint::PlatformError> {
    let args = args();
    let names = Names::open(&args.gamedata);
    let shared = socket::spawn(args.port);
    let v = Models::default();

    let ui = MainWindow::new()?;
    ui.set_targets(ModelRc::from(v.targets.clone()));
    ui.set_players(ModelRc::from(v.players.clone()));
    ui.set_skills(ModelRc::from(v.skills.clone()));
    ui.set_lines(ModelRc::from(v.lines.clone()));
    let sel = Rc::new(RefCell::new(Selection::default()));
    let s = sel.clone();
    ui.on_pick_target(move |i| {
        let mut s = s.borrow_mut();
        s.target = s.target_ids.get(i as usize).copied().unwrap_or(0);
        s.changed = true;
    });
    let s = sel.clone();
    ui.on_pick_player(move |id| {
        let mut s = s.borrow_mut();
        s.player = id.parse().unwrap_or(0);
        s.changed = true;
    });

    let overlay = OverlayWindow::new()?;
    overlay.set_players(ModelRc::from(v.overlay.clone()));
    overlay.window().set_position(PhysicalPosition::new(40, 200));

    // Closing the main window hides it; only the tray ends the program.
    let tray = Tray::new()?;
    let w = ui.as_weak();
    tray.on_show_main(move || {
        if let Some(ui) = w.upgrade() {
            show_main(&ui);
        }
    });
    let (w, t) = (overlay.as_weak(), tray.as_weak());
    tray.on_toggle_lock(move || {
        let (Some(o), Some(t)) = (w.upgrade(), t.upgrade()) else { return };
        let locked = !o.get_locked();
        o.set_locked(locked);
        t.set_overlay_locked(locked);
        win::set_overlay_style(o.window(), locked);
    });
    let (w, t) = (overlay.as_weak(), tray.as_weak());
    tray.on_toggle_overlay(move || {
        let (Some(o), Some(t)) = (w.upgrade(), t.upgrade()) else { return };
        let shown = !t.get_overlay_shown();
        t.set_overlay_shown(shown);
        let _ = if shown { o.show() } else { o.hide() };
    });
    tray.on_quit(|| {
        let _ = slint::quit_event_loop();
    });

    if args.child {
        listen_to_backend(tray.as_weak());
    }
    let timer = Timer::default();
    let (w, o) = (ui.as_weak(), overlay.as_weak());
    let (mut main_version, mut overlay_version, mut styled) = (u64::MAX, u64::MAX, false);
    timer.start(TimerMode::Repeated, REFRESH, move || {
        let (Some(ui), Some(o)) = (w.upgrade(), o.upgrade()) else { return };
        let shared = shared.lock().unwrap();
        let mut sel = sel.borrow_mut();
        let m = &shared.model;
        // Hiding destroys the native window, so the style is set after every show.
        styled = o.window().is_visible() && (styled || win::set_overlay_style(o.window(), o.get_locked()));
        if styled && overlay_version != m.version {
            overlay_version = m.version;
            update_overlay(&o, &v, m, &names);
        }
        let drawn = ui.window().is_visible() && !ui.window().is_minimized();
        if drawn && (main_version != m.version || sel.changed) {
            if main_version != m.version {
                sel.follow(m);
            }
            main_version = m.version;
            sel.changed = false;
            update_main(&ui, &v, &shared, &mut sel, &names);
        }
    });
    ui.show()?;
    overlay.show()?;
    tray.show()?;
    slint::run_event_loop_until_quit()
}
