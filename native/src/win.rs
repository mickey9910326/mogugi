//! Window behaviour Slint does not offer.

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::winit_030::WinitWindowAccessor;
use std::{cell::Cell, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::Gdi::{MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL, MonitorFromPoint},
    System::Threading::{AttachThreadInput, GetCurrentThreadId},
    UI::{
        HiDpi::*,
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

thread_local! {
    /// Windows made while this is set take no focus and no place on the taskbar.
    static QUIET: Cell<bool> = const { Cell::new(false) };
}

/// Picks the window system; call it before the first window.
pub fn start() -> Result<(), slint::PlatformError> {
    use slint::winit_030::winit::platform::windows::WindowAttributesExtWindows;
    // Now, not with the first window: where that one goes is checked in real pixels.
    // SAFETY: takes no pointers.
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    i_slint_renderer_software::set_subpixel_order(subpixel_order());
    slint::BackendSelector::new()
        .with_winit_window_attributes_hook(|a| if QUIET.get() { a.with_active(false).with_skip_taskbar(true) } else { a.with_undecorated_shadow(true) })
        .select()
}

/// What Windows is set to for its own text.
fn subpixel_order() -> i_slint_renderer_software::SubpixelOrder {
    use i_slint_renderer_software::SubpixelOrder;
    let get = |what| {
        let mut v = 0u32;
        // SAFETY: each of these settings is written as one 32-bit value.
        let ok = unsafe { SystemParametersInfoW(what, 0, (&raw mut v).cast(), 0) };
        if ok == 0 { 0 } else { v }
    };
    if get(SPI_GETFONTSMOOTHING) == 0 || get(SPI_GETFONTSMOOTHINGTYPE) != FE_FONTSMOOTHINGCLEARTYPE {
        SubpixelOrder::None
    } else if get(SPI_GETFONTSMOOTHINGORIENTATION) == FE_FONTSMOOTHINGORIENTATIONBGR {
        SubpixelOrder::Bgr
    } else {
        SubpixelOrder::Rgb
    }
}

/// Makes a window that is not activated and has no taskbar button.
pub fn quiet<T>(new: impl FnOnce() -> Result<T, slint::PlatformError>) -> Result<T, slint::PlatformError> {
    QUIET.set(true);
    let ui = new();
    QUIET.set(false);
    ui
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

/// Plain text in the .slint files, in px.
const DRAWN_SIZE: f32 = 15.0;
/// Plain text unless the settings say otherwise.
pub const TEXT_SIZE: f32 = 13.0;

thread_local! {
    static ZOOM: Cell<f32> = const { Cell::new(TEXT_SIZE / DRAWN_SIZE) };
}

pub fn set_text_size(px: f32) {
    ZOOM.set(px.clamp(10.0, 20.0) / DRAWN_SIZE);
}

/// How much the monitor of a window enlarges logical px, without the zoom.
pub fn monitor_factor(w: &slint::Window) -> f32 {
    w.with_winit_window(|w| w.scale_factor() as f32).unwrap_or_else(|| w.scale_factor())
}

/// Draws a window at the chosen text size; its own size stays unless what it shows, at least
/// `min` px as drawn, no longer fits. Does nothing before the window exists.
pub fn zoom(w: &slint::Window, min: (f32, f32)) {
    let factor = monitor_factor(w) * ZOOM.get();
    if !w.has_winit_window() || w.scale_factor() == factor {
        return;
    }
    set_factor(w, factor);
    // Slint tells Windows the least size only once. Setting it ends a maximized window.
    if !w.is_maximized() {
        let min = slint::winit_030::winit::dpi::PhysicalSize::new((min.0 * factor).ceil() as u32, (min.1 * factor).ceil() as u32);
        w.with_winit_window(|w| w.set_min_inner_size(Some(min)));
    }
}

fn set_factor(w: &slint::Window, factor: f32) {
    use slint::platform::WindowEvent;
    w.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: factor });
    w.dispatch_event(WindowEvent::Resized { size: w.size().to_logical(factor) });
}

/// Keeps the zoom when the window moves to a monitor of another scale, which Slint would take alone.
pub fn keep_zoom(w: &slint::Window) {
    use slint::winit_030::{EventResult, winit::event::WindowEvent};
    w.on_winit_window_event(|w, e| {
        let WindowEvent::ScaleFactorChanged { scale_factor, .. } = e else { return EventResult::Propagate };
        set_factor(w, *scale_factor as f32 * ZOOM.get());
        EventResult::PreventDefault
    });
}

/// How much the monitor at a point enlarges logical px.
pub fn monitor_scale(x: i32, y: i32) -> f32 {
    let (mut dpi, mut dpi_y) = (96, 96);
    // SAFETY: both results are written during the call.
    unsafe { GetDpiForMonitor(MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST), MDT_EFFECTIVE_DPI, &mut dpi, &mut dpi_y) };
    dpi as f32 / 96.0
}

/// Like the close button of Windows.
pub fn close(w: &slint::Window) {
    if let Some(h) = hwnd(w) {
        // SAFETY: only queues a message to a live window.
        unsafe { PostMessageW(h, WM_CLOSE, 0, 0) };
    }
}

pub fn on_a_monitor(x: i32, y: i32) -> bool {
    // SAFETY: takes no pointers.
    !unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONULL) }.is_null()
}

thread_local! {
    /// Width and height of the part of the main window that moves it, in logical px.
    static GRIP: Cell<(f32, f32)> = const { Cell::new((0.0, 0.0)) };
}

pub fn set_grip(width: f32, height: f32) {
    GRIP.set((width, height));
}

/// What the frame of the main window did; the title bar shows it.
pub enum Frame {
    Maximized(bool),
    Focused(bool),
}

/// Lets Windows treat the title bar the UI draws like its own: moving, snapping, double click and
/// the system menu. The edges size the window. Calling it again changes nothing.
pub fn own_title_bar(w: &slint::Window, changed: fn(Frame)) {
    use windows_sys::Win32::Graphics::Dwm::*;
    dark_title_bar(w);
    let Some(h) = hwnd(w) else { return };
    // The shadow needs one line of the old title bar to stay; it gets the color of ours (0xBBGGRR).
    let looks = [(DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND), (DWMWA_CAPTION_COLOR, 0x13100e), (DWMWA_BORDER_COLOR, 0x372f2c)];
    // SAFETY: the window is live and of this thread; each attribute is four bytes long.
    // `changed` travels as a number and is the same function each time.
    unsafe {
        for (what, value) in &looks {
            DwmSetWindowAttribute(h, *what as u32, (&raw const *value).cast(), 4);
        }
        SetWindowSubclass(h, Some(title_bar_proc), 1, changed as usize);
    }
}

unsafe extern "system" fn title_bar_proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, changed: usize) -> LRESULT {
    // SAFETY: `own_title_bar` passed this function; the handle is the window being called.
    unsafe {
        let changed: fn(Frame) = std::mem::transmute(changed);
        match msg {
            WM_NCHITTEST => {
                let mut r = RECT::default();
                GetWindowRect(h, &mut r);
                let (x, y) = (lp as i16 as i32, (lp >> 16) as i16 as i32);
                return hit(x - r.left, y - r.top, r.right - r.left, r.bottom - r.top, GetDpiForWindow(h) as f32 / 96.0, IsZoomed(h) != 0, (GRIP.get().0 * ZOOM.get(), GRIP.get().1 * ZOOM.get())) as LRESULT;
            }
            WM_SIZE if wp as u32 != SIZE_MINIMIZED => changed(Frame::Maximized(wp as u32 == SIZE_MAXIMIZED)),
            WM_NCACTIVATE => changed(Frame::Focused(wp != 0)),
            _ => {}
        }
        DefSubclassProc(h, msg, wp, lp)
    }
}

/// The part of the window at a point in physical px from its corner.
fn hit(x: i32, y: i32, width: i32, height: i32, scale: f32, maximized: bool, grip: (f32, f32)) -> u32 {
    let edge = (5.0 * scale) as i32;
    if !maximized {
        // The corners reach further, or they are hard to find.
        let (near_l, near_r) = (x < edge * 3, x >= width - edge * 3);
        let (near_t, near_b) = (y < edge * 3, y >= height - edge * 3);
        let (l, r, t, b) = (x < edge, x >= width - edge, y < edge, y >= height - edge);
        match () {
            _ if (t && near_l) || (l && near_t) => return HTTOPLEFT,
            _ if (t && near_r) || (r && near_t) => return HTTOPRIGHT,
            _ if (b && near_l) || (l && near_b) => return HTBOTTOMLEFT,
            _ if (b && near_r) || (r && near_b) => return HTBOTTOMRIGHT,
            _ if t => return HTTOP,
            _ if b => return HTBOTTOM,
            _ if l => return HTLEFT,
            _ if r => return HTRIGHT,
            _ => {}
        }
    }
    if (x as f32) < grip.0 * scale && (y as f32) < grip.1 * scale { HTCAPTION } else { HTCLIENT }
}

#[cfg(test)]
#[test]
fn the_frame_is_hit_where_it_is_drawn() {
    let at = |x, y, max| hit(x, y, 1500, 900, 1.5, max, (600.0, 34.0));
    assert_eq!((at(400, 20, false), at(400, 50, false), at(400, 51, false)), (HTCAPTION, HTCAPTION, HTCLIENT));
    // The buttons right of the grip.
    assert_eq!((at(899, 20, false), at(900, 20, false)), (HTCAPTION, HTCLIENT));
    assert_eq!((at(400, 0, false), at(400, 0, true)), (HTTOP, HTCAPTION));
    assert_eq!((at(0, 0, false), at(1499, 10, false), at(0, 899, false), at(1490, 899, false)), (HTTOPLEFT, HTTOPRIGHT, HTBOTTOMLEFT, HTBOTTOMRIGHT));
    assert_eq!((at(0, 400, false), at(1499, 400, false), at(700, 899, false)), (HTLEFT, HTRIGHT, HTBOTTOM));
    assert_eq!(at(1499, 0, true), HTCLIENT);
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

/// Puts a picture on the clipboard: as PNG, and as the bitmap older programs read.
pub fn copy_picture(p: &slint::SharedPixelBuffer<slint::Rgba8Pixel>) -> Result<(), Box<dyn std::error::Error>> {
    use clipboard_win::{Clipboard, formats, raw, register_format};
    use image::ImageEncoder;
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png).write_image(p.as_bytes(), p.width(), p.height(), image::ExtendedColorType::Rgba8)?;
    // A BITMAPINFOHEADER, then the rows from the bottom up as BGRA.
    let mut dib = Vec::with_capacity(40 + p.as_bytes().len());
    for v in [40, p.width(), p.height(), 1 | 32 << 16, 0, 0, 0, 0, 0, 0] {
        dib.extend_from_slice(&v.to_le_bytes());
    }
    for row in p.as_slice().chunks(p.width() as usize).rev() {
        dib.extend(row.iter().flat_map(|c| [c.b, c.g, c.r, 255]));
    }
    let _open = Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
    raw::empty().map_err(|e| e.to_string())?;
    raw::set_without_clear(formats::CF_DIB, &dib).map_err(|e| e.to_string())?;
    let format = register_format("PNG").ok_or("no PNG format")?;
    raw::set_without_clear(format.get(), &png).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use windows_sys::Win32::System::StationsAndDesktops::{CreateWindowStationW, SetProcessWindowStation};

    #[test]
    fn a_picture_is_copied_in_both_formats() {
        // A window station of its own has its own clipboard, so the user's stays as it is.
        // SAFETY: no name and no attributes; the handle lives as long as the test process.
        unsafe { assert_ne!(SetProcessWindowStation(CreateWindowStationW(std::ptr::null(), 0, 0x10000000, std::ptr::null())), 0) };
        let mut p = slint::SharedPixelBuffer::<slint::Rgba8Pixel>::new(2, 2);
        p.make_mut_slice()[0] = slint::Rgba8Pixel { r: 1, g: 2, b: 3, a: 255 };
        super::copy_picture(&p).unwrap();
        let _open = clipboard_win::Clipboard::new().unwrap();
        let read = |f| {
            let mut v = Vec::new();
            clipboard_win::raw::get_vec(f, &mut v).unwrap();
            v
        };
        let png = read(clipboard_win::register_format("PNG").unwrap().get());
        assert_eq!(image::load_from_memory(&png).unwrap().to_rgba8().get_pixel(0, 0).0, [1, 2, 3, 255]);
        let dib = read(clipboard_win::formats::CF_DIB);
        assert_eq!((dib.len(), &dib[48..52]), (56, &[3, 2, 1, 255][..]));
    }
}
