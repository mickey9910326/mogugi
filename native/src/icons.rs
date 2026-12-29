//! Pictures of the game from icons.sqlite, decoded when first shown.

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use slint::{Image, Rgba8Pixel, SharedPixelBuffer};
use std::{cell::RefCell, collections::HashMap, path::Path};

/// Shown where the game has no picture.
const BLANK: (&str, i32) = ("cc", 1110);
/// A full page of items shows a few hundred pictures; older ones are read again.
const KEEP: usize = 1500;

pub struct Icons {
    db: Option<Connection>,
    cache: RefCell<HashMap<(String, i32), Image>>,
}

impl Icons {
    pub fn open(gamedata: &Path) -> Icons {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let db = Connection::open_with_flags(gamedata.join("icons.sqlite"), flags).ok();
        if let Some(db) = &db {
            let _ = db.pragma_update(None, "cache_size", -256);
        }
        Icons { db, cache: Default::default() }
    }

    pub fn get(&self, kind: &str, id: i32) -> Image {
        if kind.is_empty() {
            return Image::default();
        }
        let key = (kind.to_owned(), id);
        if let Some(i) = self.cache.borrow().get(&key) {
            return i.clone();
        }
        let image = self.read(kind, id).or_else(|| self.read(BLANK.0, BLANK.1)).unwrap_or_default();
        let mut cache = self.cache.borrow_mut();
        if cache.len() >= KEEP {
            cache.clear();
        }
        cache.insert(key, image.clone());
        image
    }

    fn read(&self, kind: &str, id: i32) -> Option<Image> {
        let sql = "SELECT png FROM icon JOIN map USING (icon_id) WHERE kind = ? AND id = ?";
        let png: Vec<u8> = self.db.as_ref()?.prepare_cached(sql).ok()?.query_row((kind, id), |r| r.get(0)).optional().ok()??;
        let i = image::load_from_memory_with_format(&png, image::ImageFormat::Png).ok()?.into_rgba8();
        Some(Image::from_rgba8(SharedPixelBuffer::<Rgba8Pixel>::clone_from_slice(i.as_raw(), i.width(), i.height())))
    }
}
