//! The windows over the game. Locked, every group of frames has a small window
//! of its own, as one the size of the game would cost its pixels in memory.
//! Only while the layout is edited there is one over the whole game.

use crate::{Args, Engine, GameIcons, Out, OverlayEditor, OverlayInput, OverlayWindow, OvCell, OvEdit, OvLayer, OvMember, OvPath, OvRect, OvText, OvTile, adopt, icons, start_engine, view, win, wire_common, with_app};
use mogugi_native::speech;
use serde::Deserialize;
use slint::{ComponentHandle, PhysicalPosition, PhysicalSize, Timer, TimerMode};
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    time::{Duration, Instant},
};

const SCRIPT: &str = include_str!("../gen/overlay.js");
/// Icons come and go all the time in a fight, so an empty window stays this long.
const KEEP: Duration = Duration::from_secs(10);

adopt! {
    OvRect {};
    OvText {};
    OvTile {};
    OvPath {};
    OvLayer { paths, rects, tiles, texts };
    OvEdit { layers };
    OvCell {};
    OvMember { cells };
}

/// One entry of the view `overlay.windows`; logical px relative to the game.
#[derive(Deserialize)]
struct Place {
    key: String,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    layer: OvLayer,
}

struct Frame {
    ui: OverlayWindow,
    area: Cell<(i32, i32, u32, u32)>,
    used: Cell<Instant>,
}

/// The game's client area in physical px and its monitor's scale.
#[derive(Clone, Copy)]
struct Stage {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    scale: f32,
}

pub struct Overlay {
    pub engine: Engine,
    stage: Cell<Option<Stage>>,
    shown: Cell<bool>,
    locked: Cell<bool>,
    places: RefCell<Vec<Place>>,
    frames: RefCell<HashMap<String, Frame>>,
    editor: RefCell<Option<OverlayEditor>>,
    edit: RefCell<OvEdit>,
    tidy: Timer,
}

/// Gives a window the look of an overlay as soon as it exists.
fn style_when_ready<T: ComponentHandle + 'static>(ui: &T, through: bool, front: bool) {
    let w = ui.as_weak();
    Timer::single_shot(Duration::ZERO, move || {
        let Some(ui) = w.upgrade() else { return };
        if !win::set_overlay_style(ui.window(), through) {
            return style_when_ready(&ui, through, front);
        }
        if front {
            win::take_foreground(ui.window());
        }
    });
}

impl Overlay {
    pub fn new(a: &Args) -> Overlay {
        let engine = start_engine("overlay", SCRIPT, a, |a, m| match m {
            Out::View(channel, json) => {
                if let Some(o) = &*a.overlay.borrow() {
                    o.view(&channel, &json);
                }
            }
            Out::Event(name, json) => a.event(&name, &json, false),
        });
        let tidy = Timer::default();
        tidy.start(TimerMode::Repeated, KEEP / 2, || with_app(|a| if let Some(o) = &*a.overlay.borrow() { o.tidy() }));
        Overlay {
            engine,
            stage: Cell::default(),
            shown: Cell::default(),
            locked: Cell::new(true),
            places: RefCell::default(),
            frames: RefCell::default(),
            editor: RefCell::default(),
            edit: RefCell::default(),
            tidy,
        }
    }

    pub fn use_font(&self) {
        self.frames.borrow().values().for_each(|f| view::use_font(&f.ui));
        if let Some(e) = &*self.editor.borrow() {
            view::use_font(e);
        }
        // Its script places everything by the widths of the texts.
        self.engine.message("font", "");
    }

    /// A message `win:overlay-*` of the backend, without that prefix.
    pub fn command(&self, name: &str, json: &str) {
        match name {
            "bounds" => {
                if let Ok([x, y, w, h]) = serde_json::from_str::<[i32; 4]>(json) {
                    let scale = win::monitor_scale(x + w / 2, y + h / 2);
                    self.stage.set(Some(Stage { x, y, w, h, scale }));
                    self.engine.message2("stage", &(w as f32 / scale).to_string(), &(h as f32 / scale).to_string());
                }
            }
            "show" => self.shown.set(true),
            "hide" => self.shown.set(false),
            "through" => {
                let locked = json != "false";
                if locked && !self.locked.replace(locked) {
                    // The game reads the mouse only while it has the foreground.
                    if let Some(e) = &*self.editor.borrow() {
                        win::return_to_game(e.window());
                    }
                }
                self.locked.set(locked);
            }
            "raise" => {
                self.frames.borrow().values().for_each(|f| win::raise(f.ui.window()));
                if let Some(e) = &*self.editor.borrow() {
                    win::raise(e.window());
                }
                return;
            }
            _ => return,
        }
        self.update();
    }

    fn view(&self, channel: &str, json: &str) {
        match channel {
            "overlay.windows" => match serde_json::from_str(json) {
                Ok(v) => {
                    self.places.replace(v);
                    self.update();
                }
                Err(e) => eprintln!("view {channel}: {e}"),
            },
            "overlay.edit" => {
                let old = self.edit.borrow().clone();
                if let Some(v) = view::read(channel, json, &old) {
                    if let Some(e) = &*self.editor.borrow() {
                        e.set_edit(v.clone());
                    }
                    self.edit.replace(v);
                }
            }
            "overlay.members" => {
                if let Some(e) = &*self.editor.borrow()
                    && let Some(v) = view::read(channel, json, &e.get_members())
                {
                    e.set_members(v);
                }
            }
            "overlay.cursor" => {
                if let Some(e) = &*self.editor.borrow() {
                    e.set_cursor(serde_json::from_str::<String>(json).unwrap_or_default().into());
                }
            }
            _ => eprintln!("no view {channel}"),
        }
    }

    /// Brings the windows in line with the state.
    fn update(&self) {
        let Some(stage) = self.stage.get().filter(|_| self.shown.get()) else { return self.close() };
        if !self.locked.get() {
            self.frames.borrow_mut().drain().for_each(|(_, f)| drop(f.ui.hide()));
            return self.show_editor(stage);
        }
        if let Some(e) = self.editor.take() {
            let _ = e.hide();
        }
        let mut frames = self.frames.borrow_mut();
        let places = self.places.borrow();
        for p in places.iter() {
            let px = |v: f32| (v * stage.scale).round() as i32;
            let area = (stage.x + px(p.x), stage.y + px(p.y), px(p.w).max(1) as u32, px(p.h).max(1) as u32);
            if let Some(f) = frames.get(&p.key) {
                f.used.set(Instant::now());
                f.place(area);
                f.fill(&p.layer);
                continue;
            }
            match Frame::new(area, &p.layer) {
                Ok(f) => drop(frames.insert(p.key.clone(), f)),
                Err(e) => eprintln!("overlay window: {e}"),
            }
        }
        for (_, f) in frames.iter().filter(|(k, _)| !places.iter().any(|p| p.key == **k)) {
            f.ui.set_layer(OvLayer::default());
        }
    }

    fn show_editor(&self, s: Stage) {
        let mut editor = self.editor.borrow_mut();
        if editor.is_none() {
            let ui = match win::quiet(OverlayEditor::new) {
                Ok(ui) => ui,
                Err(e) => return eprintln!("overlay editor: {e}"),
            };
            wire_common!(&ui, self.engine);
            let i = ui.global::<OverlayInput>();
            let e = self.engine.clone();
            i.on_down(move |x, y, b| e.call("overlay.down", [x, y, b as f32]));
            let e = self.engine.clone();
            i.on_move(move |x, y, alt| e.call("overlay.move", [x, y, alt as i32 as f32]));
            let e = self.engine.clone();
            i.on_up(move |x, y| e.call("overlay.up", [x, y]));
            ui.set_edit(self.edit.borrow().clone());
            place(ui.window(), (s.x, s.y, s.w as u32, s.h as u32));
            let _ = ui.show();
            style_when_ready(&ui, false, true);
            *editor = Some(ui);
        } else if let Some(ui) = &*editor {
            place(ui.window(), (s.x, s.y, s.w as u32, s.h as u32));
        }
    }

    pub fn close(&self) {
        self.frames.borrow_mut().drain().for_each(|(_, f)| drop(f.ui.hide()));
        if let Some(e) = self.editor.take() {
            let _ = e.hide();
        }
    }

    fn tidy(&self) {
        self.frames.borrow_mut().retain(|k, f| {
            let keep = f.used.get().elapsed() < KEEP || self.places.borrow().iter().any(|p| p.key == *k);
            if !keep {
                let _ = f.ui.hide();
            }
            keep
        });
    }

    /// Ends the script too; dropping an overlay without this leaves it running.
    pub fn stop(&self) {
        self.engine.stop();
        speech::stop();
        self.tidy.stop();
        self.close();
    }

    /// `overlay` is the editor, `overlay:<n>` a frame.
    pub fn snapshot(&self, name: &str) -> Option<slint::SharedPixelBuffer<slint::Rgba8Pixel>> {
        let frames = self.frames.borrow();
        match name.split_once(':') {
            None => self.editor.borrow().as_ref()?.window().take_snapshot().ok(),
            Some((_, n)) => {
                let mut keys: Vec<_> = frames.keys().collect();
                keys.sort();
                frames[*keys.get(n.parse::<usize>().ok()?)?].ui.window().take_snapshot().ok()
            }
        }
    }
}

fn place(w: &slint::Window, (x, y, width, height): (i32, i32, u32, u32)) {
    w.set_position(PhysicalPosition::new(x, y));
    w.set_size(PhysicalSize::new(width, height));
}

impl Frame {
    fn new(area: (i32, i32, u32, u32), layer: &OvLayer) -> Result<Frame, slint::PlatformError> {
        let ui = win::quiet(OverlayWindow::new)?;
        icons::wire(&ui.global::<GameIcons>());
        view::use_font(&ui);
        let f = Frame { ui, area: Cell::new(area), used: Cell::new(Instant::now()) };
        f.fill(layer);
        place(f.ui.window(), area);
        f.ui.show()?;
        style_when_ready(&f.ui, true, false);
        Ok(f)
    }

    fn place(&self, area: (i32, i32, u32, u32)) {
        if self.area.replace(area) != area {
            place(self.ui.window(), area);
        }
    }

    fn fill(&self, layer: &OvLayer) {
        let mut l = layer.clone();
        view::Adopt::adopt(&mut l, &self.ui.get_layer());
        self.ui.set_layer(l);
    }
}
