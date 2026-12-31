use crate::*;

adopt! {
    SettingsVm { lan_urls, hints, checks };
    SetCheck {};
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json; "settings.page" => SettingsPage.vm)
}
