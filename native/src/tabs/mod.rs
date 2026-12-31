//! One module per tab: `apply` puts the views of its scripts (front/src/native/tabs) on screen.

mod about;
pub mod battle;
mod characters;
mod chat;
mod drops;
mod equipment;
mod items;
mod overlay;
mod records;
mod settings;

use crate::MainWindow;

/// True when the channel belongs to a tab.
pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    let tab = match channel.split('.').next() {
        Some("battle") => battle::apply,
        Some("records") => records::apply,
        Some("drops") => drops::apply,
        Some("chat") => chat::apply,
        Some("characters") => characters::apply,
        Some("items") => items::apply,
        Some("equipment") => equipment::apply,
        Some("overlay") => overlay::apply,
        Some("settings") => settings::apply,
        Some("about") => about::apply,
        _ => return false,
    };
    tab(ui, channel, json)
}
