//! Remembers where the user left the main window and the chart windows.

use crate::{tell_backend, win};
use serde::{Deserialize, Serialize};
use slint::{LogicalSize, PhysicalPosition, Timer, TimerMode, Weak};
use std::{cell::RefCell, collections::HashMap, time::Duration};

/// The position is in physical px, the size in logical px of the monitor, so it fits
/// monitors of any scale and does not follow the size of the text.
#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "PascalCase")]
pub struct Place {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    maximized: bool,
}

thread_local! {
    static PLACES: RefCell<HashMap<String, Place>> = RefCell::default();
}

pub fn load(json: &str) {
    PLACES.set(serde_json::from_str(json).unwrap_or_default());
}

/// Puts a window that is not shown yet where one of its kind was last, `shift` steps further.
pub fn restore(w: &slint::Window, kind: &str, shift: i32) {
    let Some(p) = PLACES.with_borrow(|p| p.get(kind).copied()).filter(|p| p.width > 0 && p.height > 0) else { return };
    w.set_size(LogicalSize::new(p.width.max(MIN.0) as f32, p.height.max(MIN.1) as f32));
    let (x, y) = (p.x + 30 * shift, p.y + 30 * shift);
    // Its title bar has to be reachable, whatever monitors there are now.
    if win::on_a_monitor(x + 60, y + 20) {
        w.set_position(PhysicalPosition::new(x, y));
    }
    w.set_maximized(p.maximized);
}

const MIN: (i32, i32) = (360, 240);

fn save(w: &slint::Window, kind: &str) {
    if w.is_minimized() || !w.is_visible() {
        return;
    }
    let old = PLACES.with_borrow(|p| p.get(kind).copied()).unwrap_or_default();
    let mut now = Place { maximized: w.is_maximized(), ..old };
    if !now.maximized {
        let (at, size) = (w.position(), w.size().to_logical(win::monitor_factor(w)));
        (now.x, now.y) = (at.x, at.y);
        (now.width, now.height) = (size.width.round() as i32, size.height.round() as i32);
    }
    if now == old || now.width <= 0 {
        return;
    }
    PLACES.with_borrow_mut(|p| p.insert(kind.to_owned(), now));
    let mut msg = serde_json::to_value(now).expect("plain numbers");
    msg["kind"] = kind.into();
    tell_backend("win:bounds", &msg.to_string());
}

/// Saves the place of a window from now on, as long as the timer lives.
pub fn follow<T: slint::ComponentHandle + 'static>(ui: &T, kind: &'static str) -> Timer {
    let (timer, w): (_, Weak<T>) = (Timer::default(), ui.as_weak());
    // Windows are moved rarely; looking now and then costs less than following every step.
    timer.start(TimerMode::Repeated, Duration::from_secs(1), move || {
        if let Some(ui) = w.upgrade() {
            save(ui.window(), kind);
        }
    });
    timer
}

/// At the end, so the last move is not lost.
pub fn save_now(ui: &impl slint::ComponentHandle, kind: &str) {
    save(ui.window(), kind);
}
