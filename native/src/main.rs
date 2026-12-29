#![windows_subsystem = "windows"]

mod icons;
mod shell;
mod tabs;
mod view;
mod win;

use mogugi_native::engine::{Engine, Mailbox, Out, Setup};
use slint::{ComponentHandle, Weak};
use std::{
    io::{BufRead, Write},
    path::PathBuf,
    rc::Rc,
    sync::Arc,
};

slint::include_modules!();

const MAIN_SCRIPT: &str = include_str!("../gen/main.js");

struct Args {
    port: u16,
    gamedata: PathBuf,
    version: String,
    /// Started by the backend: messages come on stdin and go out on stdout.
    child: bool,
}

fn args() -> Args {
    let beside_exe = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join("gamedata")));
    let mut a = Args {
        port: 8030,
        gamedata: std::env::var_os("MOGUGI_GAMEDATA_DIR").map(PathBuf::from).or(beside_exe).unwrap_or_default(),
        version: String::new(),
        child: false,
    };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--port" => a.port = it.next().and_then(|v| v.parse().ok()).unwrap_or(a.port),
            "--child" => a.child = true,
            "--gamedata" => a.gamedata = it.next().map(PathBuf::from).unwrap_or_default(),
            "--app-version" => a.version = it.next().unwrap_or_default(),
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
    child: bool,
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
        if !(shell::apply(&self.ui, channel, json) || tabs::apply(&self.ui, channel, json)) {
            eprintln!("no view {channel}");
        }
    }

    /// An event from a script or, with `from_backend`, from the backend.
    fn event(&self, name: &str, json: &str, from_backend: bool) {
        match name {
            "win:show-main" => self.show_main(),
            "host:copy" => win::copy_text(&serde_json::from_str::<String>(json).unwrap_or_default()),
            "host:open-url" => win::open_url(&serde_json::from_str::<String>(json).unwrap_or_default()),
            "host:left" => {
                let _ = slint::quit_event_loop();
            }
            _ => {
                self.engine.event(name, json);
                if !from_backend && self.child {
                    tell_backend(name, json);
                }
            }
        }
    }

    fn show_main(&self) {
        let _ = self.ui.show();
        self.ui.window().set_minimized(false);
        win::bring_to_front(self.ui.window());
        win::dark_title_bar(self.ui.window());
        self.engine.message("shown", "1");
    }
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
    // The script saves pending settings first, then answers with host:left.
    engine.message("leaving", "");
    slint::Timer::single_shot(std::time::Duration::from_secs(1), || {
        let _ = slint::quit_event_loop();
    });
}

fn main() -> Result<(), slint::PlatformError> {
    let args = args();
    let icons = Rc::new(icons::Icons::open(&args.gamedata));
    let ui = MainWindow::new()?;
    ui.global::<GameIcons>().on_get(move |kind, id| icons.get(&kind, id));
    ui.global::<Shell>().set_version(args.version.as_str().into());
    let engine = start_engine("main", MAIN_SCRIPT, &args, |a, m| match m {
        Out::View(channel, json) => a.view(&channel, &json),
        Out::Event(name, json) => a.event(&name, &json, false),
    });
    shell::wire(&ui, &engine);
    tabs::wire(&ui, &engine);

    // Closing the main window hides it; only the tray ends the program.
    let e = engine.clone();
    ui.window().on_close_requested(move || {
        e.message("shown", "0");
        slint::CloseRequestResponse::HideWindow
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

    ui.show()?;
    tray.show()?;
    APP.with(|a| {
        let _ = a.set(App { ui, tray, engine, child: args.child });
    });
    if args.child {
        listen_to_backend();
    }
    with_app(|a| win::dark_title_bar(a.ui.window()));
    slint::run_event_loop_until_quit()
}
