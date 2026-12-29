use crate::*;

adopt! {
    EqTop {};
    EqRead {};
    EqGuide { items };
    EqCode {};
    EqFolds {};
    EqInfo {};
    EqStat {};
    EqStatGroup { rows };
    EqStats { groups, others };
    EqSlot {};
    EqSlotRow { cells };
    EqSource {};
    EqBoard { main, rows, runes, lines };
    EqLine {};
    EqDetail { lines };
    EqColumn {};
    EqRow { cells };
    EqTable { columns, rows, foot };
    EqPart {};
    EqEffect {};
    EqChart { effects };
    EqCard {};
    EqCardGroup {};
    EqTrait {};
    EqName {};
    EqExtra { parts, tabs, chart, deck, bonuses, rest, traits, pets, dolls };
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json;
        "equipment.top" => Equipment.top, "equipment.guide" => Equipment.guide, "equipment.code" => Equipment.code,
        "equipment.folds" => Equipment.folds, "equipment.info" => Equipment.info, "equipment.stats" => Equipment.stats,
        "equipment.board" => Equipment.board, "equipment.detail" => Equipment.detail, "equipment.tip" => Equipment.tip,
        "equipment.table" => Equipment.table, "equipment.extra" => Equipment.extra)
}
