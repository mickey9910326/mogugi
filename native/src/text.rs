//! Widths of texts, so the scripts can place them before a window draws them.

use std::cell::RefCell;
use windows_sys::Win32::{Foundation::SIZE, Graphics::Gdi::*};

/// Measured this large, the widths are those of the outlines, without rounding to pixels.
const EM: i32 = 1000;

struct Ruler {
    ui: String,
    dc: HDC,
    fonts: [HFONT; 4],
}

thread_local! {
    static RULER: RefCell<Option<Ruler>> = const { RefCell::new(None) };
}

impl Ruler {
    fn new(ui: String) -> Ruler {
        let font = |bold: bool, name: &str| {
            let mut f = LOGFONTW { lfHeight: -EM, lfWeight: if bold { 700 } else { 400 }, lfCharSet: DEFAULT_CHARSET, ..Default::default() };
            for (to, c) in f.lfFaceName.iter_mut().zip(name.encode_utf16()) {
                *to = c;
            }
            // SAFETY: the structure is complete and only read during the call.
            unsafe { CreateFontIndirectW(&f) }
        };
        let mono = "Consolas";
        // SAFETY: a memory DC of the screen needs no other handle; it lives as long as the thread.
        let dc = unsafe { CreateCompatibleDC(std::ptr::null_mut()) };
        let fonts = [font(false, &ui), font(true, &ui), font(false, mono), font(true, mono)];
        Ruler { ui, dc, fonts }
    }

    fn width(&self, text: &[u16], font: usize) -> i32 {
        let mut size = SIZE { cx: 0, cy: 0 };
        // SAFETY: the DC and the font are live and `text` is passed with its length.
        unsafe {
            SelectObject(self.dc, self.fonts[font]);
            GetTextExtentPoint32W(self.dc, text.as_ptr(), text.len() as i32, &mut size);
        }
        size.cx
    }

    /// How far the middle of a glyph lies below that of its line, in EM.
    fn sink(&self, glyph: char, font: usize) -> f64 {
        let fixed = |v: i16| FIXED { fract: 0, value: v };
        let same = MAT2 { eM11: fixed(1), eM12: fixed(0), eM21: fixed(0), eM22: fixed(1) };
        // SAFETY: both structures outlive the calls, and only the metrics are asked for.
        unsafe {
            let (mut line, mut g): (OUTLINETEXTMETRICW, GLYPHMETRICS) = (std::mem::zeroed(), std::mem::zeroed());
            SelectObject(self.dc, self.fonts[font]);
            GetOutlineTextMetricsW(self.dc, size_of::<OUTLINETEXTMETRICW>() as u32, &mut line);
            if GetGlyphOutlineW(self.dc, glyph as u32, GGO_METRICS, &mut g, 0, std::ptr::null_mut(), &same) == GDI_ERROR as u32 {
                return 0.0;
            }
            // The same heights Slint lays a line out by.
            let typo = line.otmfsSelection & 0x80 != 0;
            let (up, down) = if typo { (line.otmAscent, line.otmDescent) } else { (line.otmMacAscent, line.otmMacDescent) };
            (up + down) as f64 / 2.0 - g.gmptGlyphOrigin.y as f64 + g.gmBlackBoxY as f64 / 2.0
        }
    }
}

impl Drop for Ruler {
    fn drop(&mut self) {
        // SAFETY: the DC goes first, so no font is selected any more.
        unsafe {
            DeleteDC(self.dc);
            self.fonts.iter().for_each(|f| _ = DeleteObject(*f));
        }
    }
}

fn ruled<T>(ask: impl FnOnce(&Ruler) -> T) -> T {
    let ui = crate::fonts::current();
    RULER.with_borrow_mut(|r| {
        if r.as_ref().is_none_or(|r| r.ui != ui) {
            *r = None;
        }
        ask(r.get_or_insert_with(|| Ruler::new(ui)))
    })
}

/// The width of `text` at a font size of 1 px.
pub fn width(text: &str, bold: bool, mono: bool) -> f64 {
    let wide: Vec<u16> = text.encode_utf16().collect();
    ruled(|r| r.width(&wide, bold as usize + 2 * mono as usize)) as f64 / EM as f64
}

/// How far down the figures go to stand level with the Chinese beside them, at a font size of 1 px.
pub fn figure_drop() -> f64 {
    ruled(|r| r.sink('國', 0) - r.sink('0', 3)) / EM as f64
}

#[cfg(test)]
mod tests {
    use super::{figure_drop, width};

    #[test]
    fn widths_follow_the_fonts() {
        assert_eq!(width("", false, false), 0.0);
        assert!((width("蘑菇", false, false) - 2.0).abs() < 0.1);
        let digits = width("00", true, true);
        assert!((digits - width("1%", true, true)).abs() < 0.01 && digits > 0.9 && digits < 1.3);
    }

    #[test]
    fn figures_go_down_a_little() {
        assert!((0.02..0.25).contains(&figure_drop()), "{}", figure_drop());
    }
}
