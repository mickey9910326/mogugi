use crate::*;

adopt! {
    RecordIcon {};
    RecordLine { arcana, chest, rare };
    DetailPlayer {};
    ChestLine { items };
    DetailVm { players, party, lines };
    RecordColumn {};
    RecordHead { columns };
    FilterOptions { items };
    ColumnToggle {};
    RecordsBar { picked, pages, columns };
    RecordsState {};
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json;
        "records.head" => Records.head, "records.rows" => Records.rows, "records.details" => Records.details,
        "records.options" => Records.options, "records.bar" => Records.bar, "records.state" => Records.state)
}
