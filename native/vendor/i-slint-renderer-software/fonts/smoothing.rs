//! Not in upstream: text as smooth as Windows itself draws it, with one coverage value per color
//! stripe of a pixel and more contrast.

use core::sync::atomic::{AtomicU8, Ordering};

/// How the color stripes of a pixel lie on the screen.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum SubpixelOrder {
    /// Whole pixels only.
    None,
    /// Red on the left, as on most screens.
    Rgb,
    /// Blue on the left.
    Bgr,
}

static ORDER: AtomicU8 = AtomicU8::new(SubpixelOrder::None as u8);

/// Call it before the first text is drawn: glyphs already rendered are kept as they are.
pub fn set_subpixel_order(order: SubpixelOrder) {
    ORDER.store(order as u8, Ordering::Relaxed);
}

pub(crate) fn subpixel_order() -> SubpixelOrder {
    match ORDER.load(Ordering::Relaxed) {
        1 => SubpixelOrder::Rgb,
        2 => SubpixelOrder::Bgr,
        _ => SubpixelOrder::None,
    }
}

/// How much partly covered pixels are lifted. Without it thin strokes look faint, light ones on a
/// dark background most of all.
const CONTRAST: u32 = 100;

/// `coverage * (k + 1) / (coverage * k + 1)` for k = `CONTRAST` percent.
const LIFTED: [u8; 256] = {
    let mut t = [0; 256];
    let mut c = 0;
    while c < 256 {
        let below = c as u32 * CONTRAST + 25500;
        t[c] = ((c as u32 * (CONTRAST + 100) * 255 + below / 2) / below) as u8;
        c += 1;
    }
    t
};

pub(crate) fn lift(coverage: &mut [u8]) {
    for c in coverage {
        *c = LIFTED[*c as usize];
    }
}

/// Spreads each stripe over its neighbors, or the colors would show as fringes. Sums to 256.
const FILTER: [u32; 5] = [8, 77, 86, 77, 8];

/// Turns coverage at three times the width into one RGB value per pixel. `left` is where the
/// coverage starts, in stripes. Returns the RGB bytes, their width and where they start.
pub(crate) fn filter(
    coverage: &[u8],
    width: usize,
    left: i32,
    bgr: bool,
) -> (alloc::vec::Vec<u8>, usize, i32) {
    let reach = FILTER.len() as i32 / 2;
    let first = (left - reach).div_euclid(3);
    let end = (left + width as i32 + reach + 2).div_euclid(3);
    let out_width = (end - first) as usize;
    let mut out = alloc::vec::Vec::with_capacity(coverage.len() / width.max(1) * out_width * 3);
    for row in coverage.chunks_exact(width.max(1)) {
        let stripe = |i: i32| {
            let sum: u32 = (0..)
                .zip(FILTER)
                .filter_map(|(k, f)| Some(*row.get(usize::try_from(i + k - reach).ok()?)? as u32 * f))
                .sum();
            LIFTED[(sum >> 8) as usize]
        };
        for x in 0..out_width as i32 {
            let at = (first + x) * 3 - left;
            let [r, g, b] = [stripe(at), stripe(at + 1), stripe(at + 2)];
            out.extend(if bgr { [b, g, r] } else { [r, g, b] });
        }
    }
    (out, out_width, first)
}

#[test]
fn filter_keeps_the_ink_and_its_place() {
    // One full pixel, three stripes wide, at pixel 2.
    let (out, width, first) = filter(&[255; 3], 3, 6, false);
    assert_eq!((width, first), (3, 1));
    let [[r0, g0, b0], [r1, g1, b1], [r2, g2, b2]] = out.as_chunks::<3>().0[..] else { panic!() };
    assert!(g1 > 200 && r1 == b1);
    assert!(b0 > g0 && r0 == 0);
    assert!(r2 > g2 && b2 == 0);
    // Bounds left of the origin round down, not toward zero.
    assert_eq!(filter(&[255; 3], 3, -4, false).2, -2);
}

#[test]
fn lift_keeps_the_ends() {
    assert_eq!((LIFTED[0], LIFTED[255]), (0, 255));
    assert!(LIFTED.is_sorted() && LIFTED[100] > 100);
}
