use crate::*;

adopt! {
    CharChip {};
    CharEquip { chips };
    CharRow { equips };
    CharListVm { rows };
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json; "characters.list" => Characters.list)
}
