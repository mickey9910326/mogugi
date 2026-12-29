//! One module per tab: `wire` connects its callbacks, `apply` takes its views.

use crate::MainWindow;
use mogugi_native::engine::Engine;

pub fn wire(_ui: &MainWindow, _engine: &Engine) {}

/// True when the channel belongs to a tab.
pub fn apply(_ui: &MainWindow, _channel: &str, _json: &str) -> bool {
    false
}
