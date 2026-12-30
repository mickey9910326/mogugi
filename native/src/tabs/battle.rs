use crate::*;
use slint::{ComponentHandle, LogicalSize, Rgba8Pixel, SharedPixelBuffer, platform::WindowEvent};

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
    SetView {};
    SetGeneral { guides, bosses, hidden, races };
    SetOffer { cells, rows };
    SetCcGroup { rows, chart, cover, offer };
    SetColumns { rows };
    SetOwner {};
    SetSkillCc { nav, boss, own, offer };
    SortRow {};
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    views!(ui, channel, json;
        "battle.bar" => Battle.bar, "battle.targets" => Battle.targets, "battle.boss" => Battle.boss, "battle.chart" => Battle.chart,
        "battle.zoom" => Battle.zoom, "battle.coverage" => Battle.coverage, "battle.players" => Battle.players,
        "battle.rewards" => Battle.rewards, "battle.pop" => Battle.pop,
        "battle.settings" => BattleSet.view, "battle.general" => BattleSet.general, "battle.ccGroups" => BattleSet.groups,
        "battle.columns" => BattleSet.columns, "battle.skillCc" => BattleSet.skill_cc, "battle.ccReset" => BattleSet.reset)
}

/// Draws the whole tab at the width of a phone-readable picture, twice as sharp.
pub fn picture(ui: &MainWindow, context: &str, note: &str) -> Result<SharedPixelBuffer<Rgba8Pixel>, slint::PlatformError> {
    let shot = crate::win::quiet(BattleShot::new)?;
    icons::wire(&shot.global::<GameIcons>());
    view::use_font(&shot);
    plot::wire(&shot.global::<Plot>());
    let (from, to) = (ui.global::<Battle>(), shot.global::<Battle>());
    macro_rules! copy { ($($p:ident),*) => { paste::paste! { $( to.[<set_ $p>](from.[<get_ $p>]()); )* } } }
    copy!(boss, chart, zoom, coverage, players, rewards);
    to.set_shot(true);
    shot.set_context(context.into());
    shot.set_note(note.into());
    let w = shot.window();
    w.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 2.0 });
    // Rows come into being while it is drawn, some only inside others; then the height is known.
    let mut size = LogicalSize::default();
    loop {
        let want = LogicalSize::new(shot.get_full_width(), shot.get_full_height());
        w.set_size(want);
        let picture = w.take_snapshot()?;
        if want == size {
            return Ok(picture);
        }
        size = want;
    }
}
