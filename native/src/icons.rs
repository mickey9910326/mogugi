//! Pictures of the game from icons.sqlite, decoded when first shown.

use crate::GameIcons;
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use slint::{Image, Rgba8Pixel, SharedPixelBuffer};
use std::{cell::RefCell, collections::HashMap, path::Path};

include!(concat!(env!("OUT_DIR"), "/arcana.rs"));

thread_local! {
    static ICONS: RefCell<Option<Icons>> = const { RefCell::new(None) };
}

/// Opens the pictures for the windows of this thread.
pub fn open(gamedata: &Path) {
    ICONS.set(Some(Icons::open(gamedata)));
}

pub fn wire(g: &GameIcons) {
    g.on_get(|kind, id| ICONS.with_borrow(|i| i.as_ref().map(|i| i.get(&kind, id, 0)).unwrap_or_default()));
    g.on_sized(|kind, id, px| ICONS.with_borrow(|i| i.as_ref().map(|i| i.get(&kind, id, px.clamp(0, 512) as u32)).unwrap_or_default()));
}

/// mogugi's own picture, as kind "app"; large, so that it is never drawn bigger than it is.
const APP: &[u8] = include_bytes!("../ui/assets/app.png");
/// Shown where the game has no picture.
const BLANK: (&str, i32) = ("cc", 1110);
/// A full page of items shows a few hundred pictures; older ones are read again.
const KEEP: usize = 1500;

struct Icons {
    db: Option<Connection>,
    cache: RefCell<HashMap<(String, i32, u32), Image>>,
}

impl Icons {
    fn open(gamedata: &Path) -> Icons {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let db = Connection::open_with_flags(gamedata.join("icons.sqlite"), flags).ok();
        if let Some(db) = &db {
            let _ = db.pragma_update(None, "cache_size", -256);
        }
        Icons { db, cache: Default::default() }
    }

    /// `px`: the side of the square to fill, 0 for the picture as it is.
    fn get(&self, kind: &str, id: i32, px: u32) -> Image {
        if kind.is_empty() {
            return Image::default();
        }
        let key = (kind.to_owned(), id, px);
        if let Some(i) = self.cache.borrow().get(&key) {
            return i.clone();
        }
        let image = self.read(kind, id, px).or_else(|| self.read(BLANK.0, BLANK.1, px)).unwrap_or_default();
        let mut cache = self.cache.borrow_mut();
        if cache.len() >= KEEP {
            cache.clear();
        }
        cache.insert(key, image.clone());
        image
    }

    fn read(&self, kind: &str, id: i32, px: u32) -> Option<Image> {
        if kind == "app" {
            return decode(APP, px);
        }
        if kind == "arcana" {
            return decode(ARCANA.iter().find(|a| a.0 == id)?.1, px);
        }
        let sql = "SELECT png FROM icon JOIN map USING (icon_id) WHERE kind = ? AND id = ?";
        let png: Vec<u8> = self.db.as_ref()?.prepare_cached(sql).ok()?.query_row((kind, id), |r| r.get(0)).optional().ok()??;
        decode(&png, px)
    }
}

fn decode(png: &[u8], px: u32) -> Option<Image> {
    let i = image::load_from_memory_with_format(png, image::ImageFormat::Png).ok()?.into_rgba8();
    let i = if px == 0 || i.width() != i.height() || i.width() == px { i } else { fill(&i, px) };
    Some(Image::from_rgba8(SharedPixelBuffer::<Rgba8Pixel>::clone_from_slice(i.as_raw(), i.width(), i.height())))
}

/// Every new pixel is the average of what it covers, so the edges stay sharp at any size.
fn fill(from: &image::RgbaImage, px: u32) -> image::RgbaImage {
    let step = from.width() as f32 / px as f32;
    let share = |to: u32, at: u32| (((to + 1) as f32 * step).min((at + 1) as f32) - (to as f32 * step).max(at as f32)).max(0.0);
    let reach = |to: u32| (to as f32 * step) as u32..(((to + 1) as f32 * step).ceil() as u32).min(from.width());
    image::RgbaImage::from_fn(px, px, |x, y| {
        let (mut sum, mut alpha, mut area) = ([0.0; 3], 0.0, 0.0);
        for v in reach(y) {
            for u in reach(x) {
                let (p, part) = (from.get_pixel(u, v).0, share(x, u) * share(y, v));
                let a = part * p[3] as f32;
                (0..3).for_each(|c| sum[c] += a * p[c] as f32);
                alpha += a;
                area += part;
            }
        }
        let c = |i: usize| if alpha > 0.0 { (sum[i] / alpha).round() as u8 } else { 0 };
        image::Rgba([c(0), c(1), c(2), if area > 0.0 { (alpha / area).round() as u8 } else { 0 }])
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};

    #[test]
    fn fill_averages_what_a_pixel_covers() {
        let checks = RgbaImage::from_fn(2, 2, |x, _| if x == 0 { Rgba([0, 0, 0, 255]) } else { Rgba([200, 200, 200, 255]) });
        let row: Vec<u8> = fill(&checks, 3).rows().next().unwrap().map(|p| p.0[0]).collect();
        assert_eq!(row, [0, 100, 200]);
        assert_eq!(fill(&checks, 4).get_pixel(1, 0).0[0], 0);
    }

    #[test]
    fn fill_ignores_the_colour_of_clear_pixels() {
        let half = RgbaImage::from_fn(2, 2, |x, _| if x == 0 { Rgba([0, 0, 0, 0]) } else { Rgba([200, 100, 50, 255]) });
        assert_eq!(fill(&half, 1).get_pixel(0, 0).0, [200, 100, 50, 128]);
    }
}
