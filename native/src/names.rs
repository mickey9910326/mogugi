//! Race and skill names, read one by one from the game database.

use rusqlite::{Connection, OpenFlags};
use std::{cell::RefCell, collections::HashMap, path::Path};

pub struct Names {
    db: Option<Connection>,
    cache: RefCell<HashMap<(bool, u32), Option<String>>>,
}

impl Names {
    /// A missing database only means ids are shown in place of names.
    pub fn open(dir: &Path) -> Names {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let db = Connection::open_with_flags(dir.join("mabi_tw.sqlite"), flags).ok();
        if let Some(db) = &db {
            let _ = db.pragma_update(None, "cache_size", -256);
        }
        Names { db, cache: Default::default() }
    }

    fn get(&self, skill: bool, id: u32) -> Option<String> {
        let sql = if skill { "SELECT name FROM skill WHERE id=?" } else { "SELECT name FROM race WHERE id=?" };
        self.cache
            .borrow_mut()
            .entry((skill, id))
            .or_insert_with(|| self.db.as_ref()?.prepare_cached(sql).ok()?.query_row([id], |r| r.get(0)).ok())
            .clone()
    }

    pub fn skill(&self, id: u16) -> String {
        self.get(true, id as u32).unwrap_or_else(|| format!("技能 {id}"))
    }

    pub fn race(&self, id: u32) -> String {
        let name = self.get(false, id).unwrap_or_else(|| format!("種族 {id}"));
        name.strip_suffix(&format!(" {id}")).map(str::to_owned).unwrap_or(name)
    }
}
