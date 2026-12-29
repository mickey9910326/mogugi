//! Window behaviour Slint does not offer.

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows_sys::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};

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

/// Keeps the overlay above the game without ever taking its focus. With
/// `through`, clicks reach the game as well. False until the window exists.
pub fn set_overlay_style(w: &slint::Window, through: bool) -> bool {
    let Some(hwnd) = hwnd(w) else { return false };
    // SAFETY: the handle belongs to a live window of this thread.
    unsafe {
        let old = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        let mut style = old & !(WS_EX_APPWINDOW | WS_EX_TRANSPARENT) | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
        if through {
            style |= WS_EX_TRANSPARENT;
        }
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style as isize);
        // A layered window stays invisible until its opacity is set.
        SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED;
        SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
    }
    true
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
