use crate::*;

adopt! {
    DropLineVm {};
    DropsBar { picked };
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json; "drops.options" => Drops.options, "drops.bar" => Drops.bar, "drops.lines" => Drops.lines)
}
