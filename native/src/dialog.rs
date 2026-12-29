//! The file dialog for replays.

use windows_sys::Win32::UI::Controls::Dialogs::*;

/// Asks for a recording and hands its path to `f`, on a thread of its own.
pub fn pick_recording(f: impl FnOnce(String) + Send + 'static) {
    std::thread::spawn(move || {
        let wide = |s: &str| s.encode_utf16().collect::<Vec<u16>>();
        let types = wide("封包紀錄\0*.pcapng;*.pcap;*.ndjson;*.ndjson.gz\0所有檔案\0*.*\0\0");
        let title = wide("匯入封包紀錄\0");
        let mut path = vec![0u16; 32768];
        let mut o = OPENFILENAMEW {
            lStructSize: size_of::<OPENFILENAMEW>() as u32,
            // The dialog belongs to no window: that would tie two threads together.
            lpstrFilter: types.as_ptr(),
            lpstrFile: path.as_mut_ptr(),
            nMaxFile: path.len() as u32,
            lpstrTitle: title.as_ptr(),
            Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
            ..Default::default()
        };
        // SAFETY: every text ends with a zero and outlives the call; the path buffer has its size.
        if unsafe { GetOpenFileNameW(&mut o) } != 0 {
            let n = path.iter().position(|&c| c == 0).unwrap_or(0);
            f(String::from_utf16_lossy(&path[..n]));
        }
    });
}
