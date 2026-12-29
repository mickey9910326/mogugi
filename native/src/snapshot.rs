//! Pictures of the windows for development: with MOGUGI_UI_SNAPSHOTS set to a
//! folder, a file `<name>.want` there is answered with `<name>.png`. Unlike a
//! screenshot this works while the screen is locked or off.

use slint::{Timer, TimerMode};
use std::{path::Path, time::Duration};

/// The first line of the request names the window; `take` finds it.
pub fn serve(take: impl Fn(&str) -> Option<slint::SharedPixelBuffer<slint::Rgba8Pixel>> + 'static) -> Option<Timer> {
    let dir = std::path::PathBuf::from(std::env::var_os("MOGUGI_UI_SNAPSHOTS")?);
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(100), move || {
        for f in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let path = f.path();
            if path.extension().is_some_and(|e| e == "want") {
                let title = std::fs::read_to_string(&path).unwrap_or_default();
                match take(title.trim()) {
                    Some(p) => save(&p, &path.with_extension("png")),
                    None => eprintln!("snapshot: no window {title}"),
                }
                let _ = std::fs::remove_file(&path);
            }
        }
    });
    Some(timer)
}

pub fn save(p: &slint::SharedPixelBuffer<slint::Rgba8Pixel>, to: &Path) {
    if let Err(e) = image::save_buffer(to, p.as_bytes(), p.width(), p.height(), image::ExtendedColorType::Rgba8) {
        eprintln!("{}: {e}", to.display());
    }
}
