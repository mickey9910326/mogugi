//! Window behaviour Slint does not offer.

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::{cell::Cell, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::{MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL, MonitorFromPoint},
    System::Threading::{AttachThreadInput, GetCurrentThreadId},
    UI::{HiDpi::*, WindowsAndMessaging::*},
};

thread_local! {
    /// Windows made while this is set take no focus and no place on the taskbar.
    pub static QUIET: Cell<bool> = const { Cell::new(false) };
}

/// Picks the window system; call it before the first window.
pub fn start() -> Result<(), slint::PlatformError> {
    use slint::winit_030::winit::platform::windows::WindowAttributesExtWindows;
    // Now, not with the first window: where that one goes is checked in real pixels.
    // SAFETY: takes no pointers.
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    slint::BackendSelector::new()
        .with_winit_window_attributes_hook(|a| if QUIET.get() { a.with_active(false).with_skip_taskbar(true) } else { a })
        .select()
}

fn hwnd(w: &slint::Window) -> Option<HWND> {
    let handle = w.window_handle();
    match handle.window_handle().ok()?.as_raw() {
        RawWindowHandle::Win32(h) => Some(h.hwnd.get() as HWND),
        _ => None,
    }
}

pub fn bring_to_front(w: &slint::Window) {
    if let Some(h) = hwnd(w) {
        // SAFETY: the handle belongs to a live window of this thread.
        unsafe { SetForegroundWindow(h) };
    }
}

/// Keeps an overlay window above the game. With `through` it never takes the
/// focus and clicks reach the game. False until the window exists.
pub fn set_overlay_style(w: &slint::Window, through: bool) -> bool {
    let Some(hwnd) = hwnd(w) else { return false };
    // SAFETY: the handle belongs to a live window of this thread.
    unsafe {
        let old = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let mut style = old & !(WS_EX_APPWINDOW | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE) | WS_EX_LAYERED | WS_EX_TOOLWINDOW;
        if through {
            style |= WS_EX_TRANSPARENT | WS_EX_NOACTIVATE;
        }
        SetWindowLongW(hwnd, GWL_EXSTYLE, style as i32);
        // A layered window stays invisible until its opacity is set.
        SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED;
        SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
    }
    true
}

/// Puts an overlay window above the others, without activating it.
pub fn raise(w: &slint::Window) {
    if let Some(h) = hwnd(w) {
        // SAFETY: the handle belongs to a live window of this thread.
        unsafe { SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER) };
    }
}

/// Brings a window to the foreground. Windows only lets the program there do
/// that, so this thread joins its input queue for the call.
fn foreground(h: HWND) {
    // SAFETY: a handle that is gone only makes the calls fail.
    unsafe {
        let now = GetForegroundWindow();
        let (me, other) = (GetCurrentThreadId(), GetWindowThreadProcessId(now, null_mut()));
        let joined = other != 0 && other != me && AttachThreadInput(me, other, 1) != 0;
        SetForegroundWindow(h);
        if joined {
            AttachThreadInput(me, other, 0);
        }
    }
}

pub fn take_foreground(w: &slint::Window) {
    if let Some(h) = hwnd(w) {
        foreground(h);
    }
}

/// Gives the foreground of `w` back to the game.
pub fn return_to_game(w: &slint::Window) {
    // SAFETY: the class name ends with a zero.
    let game = unsafe { FindWindowW(windows_sys::w!("Mabinogi"), std::ptr::null()) };
    if !game.is_null() && hwnd(w) == Some(unsafe { GetForegroundWindow() }) {
        foreground(game);
    }
}

/// How much the monitor at a point enlarges logical px.
pub fn monitor_scale(x: i32, y: i32) -> f32 {
    let (mut dpi, mut dpi_y) = (96, 96);
    // SAFETY: both results are written during the call.
    unsafe { GetDpiForMonitor(MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST), MDT_EFFECTIVE_DPI, &mut dpi, &mut dpi_y) };
    dpi as f32 / 96.0
}

pub fn on_a_monitor(x: i32, y: i32) -> bool {
    // SAFETY: takes no pointers.
    !unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONULL) }.is_null()
}

/// A dark native title bar, to go with the window under it.
pub fn dark_title_bar(w: &slint::Window) {
    use windows_sys::Win32::Graphics::Dwm::{DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute};
    if let Some(h) = hwnd(w) {
        let on = 1i32;
        // SAFETY: the attribute takes a pointer to a BOOL of four bytes.
        unsafe { DwmSetWindowAttribute(h, DWMWA_USE_IMMERSIVE_DARK_MODE as u32, (&raw const on).cast(), 4) };
    }
}

/// Opens a web page in the default browser; anything else is ignored.
pub fn open_url(url: &str) {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return;
    }
    let wide: Vec<u16> = url.encode_utf16().chain([0]).collect();
    let verb: Vec<u16> = "open\0".encode_utf16().collect();
    let null = std::ptr::null();
    // SAFETY: both texts end with a zero and outlive the call.
    unsafe { windows_sys::Win32::UI::Shell::ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), wide.as_ptr(), null, null, SW_SHOWNORMAL) };
}

pub fn copy_text(text: &str) {
    if let Err(e) = clipboard_win::set_clipboard_string(text) {
        eprintln!("copy: {e}");
    }
}
