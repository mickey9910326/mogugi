//! The font of the windows and the installed ones to choose from.

use std::sync::Mutex;
use windows::{
    Win32::Graphics::DirectWrite::*,
    core::{HSTRING, Result, w},
};

pub const DEFAULT: &str = "Microsoft JhengHei";

/// Empty stands for `DEFAULT`.
static CHOSEN: Mutex<String> = Mutex::new(String::new());

pub fn current() -> String {
    let c = CHOSEN.lock().unwrap();
    if c.is_empty() { DEFAULT.into() } else { c.clone() }
}

/// Takes a name of `chinese`; anything else, such as a font removed since, gives the default.
/// Returns whether the font is another one now.
pub fn choose(name: &str) -> bool {
    let name = if name != DEFAULT && installed(name).unwrap_or(false) { name } else { "" };
    let mut c = CHOSEN.lock().unwrap();
    let changed = *c != name;
    *c = name.into();
    changed
}

fn collection() -> Result<IDWriteFontCollection> {
    let mut fonts = None;
    // SAFETY: plain DirectWrite calls; `fonts` outlives the one that fills it.
    unsafe {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
        factory.GetSystemFontCollection(&mut fonts, false)?;
    }
    fonts.ok_or_else(windows::core::Error::empty)
}

fn installed(name: &str) -> Result<bool> {
    let (mut at, mut found) = (0, Default::default());
    // SAFETY: both results outlive the call.
    unsafe { collection()?.FindFamilyName(&HSTRING::from(name), &mut at, &mut found)? };
    Ok(found.as_bool())
}

/// The families that can write Traditional Chinese, by their Chinese name where they have one.
/// Without the default, which goes by two names.
pub fn chinese() -> Vec<String> {
    let Ok(all) = collection() else { return Vec::new() };
    // SAFETY: only counts.
    let n = unsafe { all.GetFontFamilyCount() };
    let mut names: Vec<String> = (0..n).filter_map(|i| name_if_chinese(&all, i).ok().flatten()).collect();
    names.sort();
    names
}

fn name_if_chinese(all: &IDWriteFontCollection, i: u32) -> Result<Option<String>> {
    // SAFETY: `i` is below the count, and every buffer is passed with its length.
    unsafe {
        let family = all.GetFontFamily(i)?;
        let font = family.GetFirstMatchingFont(DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL)?;
        // The last one is missing from fonts made for Simplified Chinese or Japanese only.
        for c in "體龍囉".chars() {
            if !font.HasCharacter(c as u32)?.as_bool() {
                return Ok(None);
            }
        }
        let names = family.GetFamilyNames()?;
        let read = |at: u32| -> Result<String> {
            let mut text = vec![0; names.GetStringLength(at)? as usize + 1];
            names.GetString(at, &mut text)?;
            text.pop();
            Ok(String::from_utf16_lossy(&text))
        };
        for at in 0..names.GetCount() {
            if read(at)? == DEFAULT {
                return Ok(None);
            }
        }
        let (mut at, mut found) = (0, Default::default());
        names.FindLocaleName(w!("zh-tw"), &mut at, &mut found)?;
        read(if found.as_bool() { at } else { 0 }).map(Some)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_installed_fonts_are_taken() {
        let list = chinese();
        assert!(!list.iter().any(|n| n == DEFAULT || n == "微軟正黑體" || n == "Consolas"), "{list:?}");
        assert!(list.iter().all(|n| installed(n).unwrap()));
        assert!(!choose("No Such Font") && current() == DEFAULT);
        if let Some(n) = list.first() {
            assert!(choose(n) && !choose(n) && current() == *n);
            assert!(choose("") && current() == DEFAULT);
        }
    }
}
