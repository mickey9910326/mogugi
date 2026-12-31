use crate::*;

adopt! {
    AboutVm {};
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json; "about.page" => About.page)
}
