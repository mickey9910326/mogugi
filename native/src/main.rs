#![windows_subsystem = "windows"]

mod charts;
mod dialog;
mod icons;
mod overlay;
mod places;
mod plot;
mod shell;
mod snapshot;
mod tabs;
mod view;
mod win;

use mogugi_native::{
    engine::{Engine, Mailbox, Out, Setup},
    fonts,
};
use slint::{ComponentHandle, Weak};
use std::{
    cell::RefCell,
    collections::HashMap,
    io::{BufRead, Write},
    path::PathBuf,
    sync::Arc,
};

slint::include_modules!();

/// `min-width` and `min-height` of MainWindow.
const MAIN_MIN: (f32, f32) = (720.0, 480.0);
const MAIN_SCRIPT: &str = include_str!("../gen/main.js");

struct Args {
    port: u16,
    gamedata: PathBuf,
    version: String,
    /// Started by the backend: messages come on stdin and go out on stdout.
    child: bool,
    /// Where the windows were left, as JSON by kind.
    windows: String,
    /// Closing the window has not been explained yet.
    tray_hint: bool,
}

fn args() -> Args {
    let beside_exe = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join("gamedata")));
    let mut a = Args {
        port: 8030,
        gamedata: std::env::var_os("MOGUGI_GAMEDATA_DIR").map(PathBuf::from).or(beside_exe).unwrap_or_default(),
        version: String::new(),
        child: false,
        windows: String::new(),
        tray_hint: false,
    };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--port" => a.port = it.next().and_then(|v| v.parse().ok()).unwrap_or(a.port),
            "--child" => a.child = true,
            "--gamedata" => a.gamedata = it.next().map(PathBuf::from).unwrap_or_default(),
            "--app-version" => a.version = it.next().unwrap_or_default(),
            "--windows" => a.windows = it.next().unwrap_or_default(),
            "--tray-hint" => a.tray_hint = true,
            _ => {}
        }
    }
    a
}

/// A line to the backend: `name`, a tab, and the data as JSON.
fn tell_backend(name: &str, json: &str) {
    // A backend that is gone closes stdin too, which ends this program.
    let _ = writeln!(std::io::stdout(), "{name}\t{json}");
}

/// Everything the window thread needs to handle a message.
struct App {
    ui: MainWindow,
    tray: Tray,
    engine: Engine,
    overlay: RefCell<Option<overlay::Overlay>>,
    charts: charts::Charts,
    args: Args,
    tray_hint: std::cell::Cell<bool>,
}

thread_local! {
    static APP: std::cell::OnceCell<App> = const { std::cell::OnceCell::new() };
}

/// Runs `f` with the app on the window thread.
fn with_app(f: impl FnOnce(&App) + Send + 'static) {
    let _ = slint::invoke_from_event_loop(move || APP.with(|a| if let Some(a) = a.get() { f(a) }));
}

impl App {
    fn view(&self, channel: &str, json: &str) {
        if !(self.charts.view(channel, json) || shell::apply(&self.ui, channel, json) || tabs::apply(&self.ui, channel, json)) {
            eprintln!("no view {channel}");
        }
    }

    /// An event from a script or, with `from_backend`, from the backend.
    fn event(&self, name: &str, json: &str, from_backend: bool) {
        if let Some(command) = name.strip_prefix("win:overlay-") {
            return self.overlay_command(command, json);
        }
        match name {
            "win:show-main" => self.show_main(),
            "win:quit" => leave(&self.engine),
            "win:chart-open" => {
                if let Err(e) = self.charts.open(&self.engine, json) {
                    eprintln!("chart window: {e}");
                }
            }
            "win:chart-close" => self.charts.close(&serde_json::from_str::<String>(json).unwrap_or_default()),
            "win:font" => {
                if fonts::choose(&serde_json::from_str::<String>(json).unwrap_or_default()) {
                    view::use_font(&self.ui);
                    // The preview of the overlay settings is placed by text widths.
                    self.engine.message("font", "");
                    self.charts.use_font();
                    if let Some(o) = &*self.overlay.borrow() {
                        o.use_font();
                    }
                }
            }
            "win:font-size" => {
                win::set_text_size(serde_json::from_str(json).unwrap_or(win::TEXT_SIZE));
                win::zoom(self.ui.window(), MAIN_MIN);
                self.charts.zoom();
            }
            "replay:open" => {
                let import = serde_json::from_str::<serde_json::Value>(json).is_ok_and(|v| v["importBattles"] == true);
                dialog::pick_recording(move |path| {
                    tell_backend("replay:start", &serde_json::json!({ "path": path, "importBattles": import }).to_string());
                });
            }
            "host:copy" => win::copy_text(&serde_json::from_str::<String>(json).unwrap_or_default()),
            "host:shot" => {
                let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
                let text = |k: &str| v[k].as_str().unwrap_or("").to_owned();
                let done = tabs::battle::picture(&self.ui, &text("context"), &text("note")).map_err(Into::into).and_then(|p| win::copy_picture(&p));
                if let Err(e) = &done {
                    eprintln!("picture: {e}");
                }
                self.engine.call("battle.shotDone", done.is_ok());
            }
            "host:open-url" => win::open_url(&serde_json::from_str::<String>(json).unwrap_or_default()),
            "host:left" => {
                let _ = slint::quit_event_loop();
            }
            _ => {
                if name == "overlay:state" {
                    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
                    self.tray.set_overlay_hidden(v["hidden"] == true);
                    self.tray.set_overlay_locked(v["locked"] != false);
                }
                self.engine.event(name, json);
                if let Some(o) = &*self.overlay.borrow() {
                    o.engine.event(name, json);
                }
                if !from_backend && self.args.child {
                    tell_backend(name, json);
                }
            }
        }
    }

    fn overlay_command(&self, command: &str, json: &str) {
        match command {
            "open" | "close" => {
                if let Some(o) = self.overlay.take() {
                    o.stop();
                }
                if command == "open" {
                    self.overlay.replace(Some(overlay::Overlay::new(&self.args)));
                }
            }
            _ => {
                if let Some(o) = &*self.overlay.borrow() {
                    o.command(command, json);
                }
            }
        }
    }

    fn hide_main(&self) {
        places::save_now(&self.ui, "main");
        self.engine.message("shown", "0");
        let _ = self.ui.hide();
    }

    fn show_main(&self) {
        let _ = self.ui.show();
        self.ui.window().set_minimized(false);
        win::bring_to_front(self.ui.window());
        win::own_title_bar(self.ui.window(), frame_changed);
        win::zoom(self.ui.window(), MAIN_MIN);
        self.engine.message("shown", "1");
    }
}

fn frame_changed(f: win::Frame) {
    // Not at once: Windows may be asking in the middle of something Slint does.
    with_app(move |a| {
        let shell = a.ui.global::<Shell>();
        match f {
            win::Frame::Maximized(on) => shell.set_maximized(on),
            win::Frame::Focused(on) => shell.set_focused(on),
        }
    });
}

/// Follows the backend's messages; its end closes stdin and with it this program.
fn listen_to_backend() {
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            let (name, json) = line.split_once('\t').unwrap_or((&line, ""));
            let (name, json) = (name.to_owned(), json.to_owned());
            with_app(move |a| a.event(&name, &json, true));
        }
        let _ = slint::quit_event_loop();
    });
}

fn start_engine(role: &'static str, script: &'static str, a: &Args, deliver: fn(&App, Out)) -> Engine {
    let mail = Arc::new(Mailbox::default());
    let setup = Setup { role, script, port: a.port, gamedata: a.gamedata.clone() };
    Engine::start(setup, move |m| {
        if mail.put(m) {
            let mail = mail.clone();
            with_app(move |a| mail.take().into_iter().for_each(|m| deliver(a, m)));
        }
    })
}

fn leave(engine: &Engine) {
    with_app(|a| {
        places::save_now(&a.ui, "main");
        a.charts.save_places();
    });
    // The script saves pending settings first, then answers with host:left.
    engine.message("leaving", "");
    slint::Timer::single_shot(std::time::Duration::from_secs(1), || {
        let _ = slint::quit_event_loop();
    });
}

/// A panic on any thread ends the program, so the backend starts it anew
/// instead of leaving a window that shows nothing more.
fn end_on_panic() {
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |p| {
        report(p);
        std::process::exit(101);
    }));
}

fn main() -> Result<(), slint::PlatformError> {
    end_on_panic();
    let args = args();
    win::start()?;
    places::load(&args.windows);
    icons::open(&args.gamedata);
    let ui = MainWindow::new()?;
    win::keep_zoom(ui.window());
    ui.global::<Shell>().set_version(args.version.as_str().into());
    let engine = start_engine("main", MAIN_SCRIPT, &args, |a, m| match m {
        Out::View(channel, json) => a.view(&channel, &json),
        Out::Event(name, json) => a.event(&name, &json, false),
    });
    wire_common!(&ui, engine);

    // Closing the main window hides it; only the tray ends the program.
    ui.window().on_close_requested(|| {
        with_app(|a| {
            // The first time it stays until the user has read where the program goes.
            if a.tray_hint.get() { a.ui.global::<Shell>().set_tray_hint(true) } else { a.hide_main() }
        });
        slint::CloseRequestResponse::KeepWindowShown
    });
    let shell = ui.global::<Shell>();
    shell.on_grip(win::set_grip);
    shell.on_minimize(|| with_app(|a| a.ui.window().set_minimized(true)));
    shell.on_toggle_maximized(|| with_app(|a| a.ui.window().set_maximized(!a.ui.window().is_maximized())));
    shell.on_close(|| with_app(|a| win::close(a.ui.window())));
    ui.global::<Shell>().on_tray_hint_read(|| {
        with_app(|a| {
            a.tray_hint.set(false);
            a.ui.global::<Shell>().set_tray_hint(false);
            tell_backend("desktop:tray-hint-ack", "null");
            a.hide_main();
        })
    });
    let tray = Tray::new()?;
    tray.on_show_main(|| with_app(App::show_main));
    let e = engine.clone();
    tray.on_quit(move || leave(&e));
    let t: Weak<Tray> = tray.as_weak();
    let toggle = move |name: &'static str, key: &'static str, get: fn(&Tray) -> bool| {
        let t = t.clone();
        move || {
            if let Some(t) = t.upgrade() {
                tell_backend(name, &format!("{{\"{key}\":{}}}", !get(&t)));
            }
        }
    };
    tray.on_toggle_overlay(toggle("overlay:set-hidden", "hidden", Tray::get_overlay_hidden));
    tray.on_toggle_lock(toggle("overlay:set-locked", "locked", Tray::get_overlay_locked));

    places::restore(ui.window(), "main", 0);
    ui.show()?;
    tray.show()?;
    let _place = places::follow(&ui, "main");
    let child = args.child;
    APP.with(|a| {
        let tray_hint = std::cell::Cell::new(args.tray_hint);
        let _ = a.set(App { ui, tray, engine, overlay: RefCell::default(), charts: Default::default(), args, tray_hint });
    });
    if child {
        listen_to_backend();
    }
    with_app(|a| {
        win::own_title_bar(a.ui.window(), frame_changed);
        win::zoom(a.ui.window(), MAIN_MIN);
    });
    let _snapshots = snapshot::serve(|name| {
        APP.with(|a| {
            let a = a.get()?;
            if name == "picture" {
                return tabs::battle::picture(&a.ui, "context", "note").ok();
            }
            if name.starts_with("skill") || name.starts_with("condition") {
                return a.charts.picture(name);
            }
            if name.starts_with("overlay") { a.overlay.borrow().as_ref()?.snapshot(name) } else { a.ui.window().take_snapshot().ok() }
        })
    });
    slint::run_event_loop_until_quit()
}
