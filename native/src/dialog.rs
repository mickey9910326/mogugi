//! The file dialogs. They block, so call them on a thread of their own.

use windows_sys::Win32::UI::Controls::Dialogs::*;

pub struct Ask<'a> {
    pub title: &'a str,
    /// Names and patterns in turn: `["CSV 檔", "*.csv"]`.
    pub types: &'a [&'a str],
    /// Added to a name typed without one; empty for none.
    pub extension: &'a str,
}

impl Ask<'_> {
    pub fn open(&self) -> Option<String> {
        self.show("", OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST, false)
    }

    pub fn save(&self, name: &str) -> Option<String> {
        self.show(name, OFN_OVERWRITEPROMPT, true)
    }

    fn show(&self, name: &str, flags: u32, save: bool) -> Option<String> {
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let mut types: Vec<u16> = self.types.iter().chain(&["所有檔案", "*.*"]).flat_map(|t| wide(t)).collect();
        types.push(0);
        let (title, extension) = (wide(self.title), wide(self.extension));
        let mut path = vec![0u16; 32768];
        for (to, c) in path.iter_mut().zip(name.encode_utf16()) {
            *to = c;
        }
        let mut o = OPENFILENAMEW {
            lStructSize: size_of::<OPENFILENAMEW>() as u32,
            // The dialog belongs to no window: that would tie two threads together.
            lpstrFilter: types.as_ptr(),
            lpstrFile: path.as_mut_ptr(),
            nMaxFile: path.len() as u32,
            lpstrTitle: title.as_ptr(),
            lpstrDefExt: extension.as_ptr(),
            Flags: OFN_NOCHANGEDIR | OFN_EXPLORER | flags,
            ..Default::default()
        };
        // SAFETY: every text ends with a zero and outlives the call; the path buffer has its size.
        let ok = unsafe { if save { GetSaveFileNameW(&mut o) } else { GetOpenFileNameW(&mut o) } };
        let n = path.iter().position(|&c| c == 0).unwrap_or(0);
        (ok != 0).then(|| String::from_utf16_lossy(&path[..n]))
    }
}

/// Asks for a recording and hands its path to `f`, on a thread of its own.
pub fn pick_recording(f: impl FnOnce(String) + Send + 'static) {
    std::thread::spawn(move || {
        let ask = Ask { title: "匯入封包紀錄", types: &["封包紀錄", "*.pcapng;*.pcap;*.ndjson;*.ndjson.gz"], extension: "" };
        if let Some(path) = ask.open() {
            f(path);
        }
    });
}
