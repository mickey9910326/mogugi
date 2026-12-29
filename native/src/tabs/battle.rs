use crate::*;

adopt! {
    BattleBar {};
    TargetRow {};
    BossVm {};
    GridLine {};
    ChartLine {};
    ChartLane {};
    ChartVm { grid, lines, lanes };
    ZoomVm {};
    CoveragePart { cells };
    CoverageVm { parts, r#box };
    SkillGroup { chips };
    SkillVm { cells, groups };
    PlayerRowVm { skills };
    ColumnVm {};
    PlayersVm { columns, rows };
    DropVm {};
    PersonDrops { items };
    RewardsVm { party, sum, people };
    PopGroup { cells };
    PopVm { groups };
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json;
        "battle.bar" => Battle.bar, "battle.targets" => Battle.targets, "battle.boss" => Battle.boss, "battle.chart" => Battle.chart,
        "battle.zoom" => Battle.zoom, "battle.coverage" => Battle.coverage, "battle.players" => Battle.players,
        "battle.rewards" => Battle.rewards, "battle.pop" => Battle.pop)
}
