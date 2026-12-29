use crate::*;

adopt! {
    ChatMark {};
    ChatRowVm { marks };
    ChatListVm { rows };
    ChatDay {};
    ChatSideVm { days };
    ChatBarVm { scopes, days };
    ChatChip {};
    ChatChipLine { chips };
    ChatFilterVm { groups, lines };
    ChatKindRow {};
    ChatTableVm { rows };
    ChatContributeVm {};
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json;
        "chat.list" => Chat.list, "chat.side" => Chat.side, "chat.bar" => Chat.bar, "chat.filter" => Chat.filter,
        "chat.table" => Chat.table, "chat.contribute" => Chat.contribute)
}
