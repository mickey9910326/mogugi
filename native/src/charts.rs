//! The chart windows; front/src/native/charts.ts runs what they show.

use crate::*;

adopt! {
    SkStat {};
    SkHead { stats };
    SkCond {};
    SkGroup { conds };
    SkNumber {};
    SkLine { cells };
    SkGroups { groups, rows };
    SkSide {};
    SkSlot {};
    SkColumns { sides, slots };
    SkHit { marks };
    SkList { rows };
    CondVm { sorts };
    CondRow {};
    PickItem {};
    PickSection { items };
    PickVm { sections };
}

/// `min-width` and `min-height` of ChartWindow.
const MIN: (f32, f32) = (554.0, 323.0);

struct Chart {
    ui: ChartWindow,
    kind: &'static str,
    _place: slint::Timer,
}

#[derive(Default)]
pub struct Charts(RefCell<HashMap<String, Chart>>);

#[derive(serde::Deserialize)]
struct Open {
    id: String,
    kind: String,
    /// How many steps it goes down and right of where the last one was.
    shift: i32,
}

impl Charts {
    /// Shows a window, or brings it to the front when it is open.
    pub fn open(&self, engine: &Engine, json: &str) -> Result<(), Box<dyn std::error::Error>> {
        let o: Open = serde_json::from_str(json)?;
        if let Some(c) = self.0.borrow().get(&o.id) {
            c.ui.window().set_minimized(false);
            win::bring_to_front(c.ui.window());
            return Ok(());
        }
        let kind = if o.kind == "skill" { "skill" } else { "condition" };
        let ui = ChartWindow::new()?;
        ui.set_skill(kind == "skill");
        win::keep_zoom(ui.window());
        wire_common!(&ui, engine, format!("{}/", o.id));
        places::restore(ui.window(), kind, o.shift);
        let id = o.id.clone();
        let w = ui.as_weak();
        ui.window().on_close_requested(move || {
            if let Some(ui) = w.upgrade() {
                places::save_now(&ui, kind);
            }
            let id = id.clone();
            with_app(move |a| {
                a.charts.close(&id);
                a.engine.call("charts.closed", &id);
            });
            slint::CloseRequestResponse::HideWindow
        });
        ui.show()?;
        let _place = places::follow(&ui, kind);
        // The window of the system exists only after the first turn of the event loop.
        let w = ui.as_weak();
        slint::Timer::single_shot(std::time::Duration::ZERO, move || {
            if let Some(ui) = w.upgrade() {
                win::dark_title_bar(ui.window());
                win::zoom(ui.window(), MIN);
            }
        });
        self.0.borrow_mut().insert(o.id, Chart { ui, kind, _place });
        Ok(())
    }

    pub fn close(&self, id: &str) {
        let gone = self.0.borrow_mut().remove(id);
        if let Some(c) = gone {
            places::save_now(&c.ui, c.kind);
            let _ = c.ui.hide();
        }
    }

    pub fn use_font(&self) {
        self.0.borrow().values().for_each(|c| view::use_font(&c.ui));
    }

    pub fn zoom(&self) {
        self.0.borrow().values().for_each(|c| win::zoom(c.ui.window(), MIN));
    }

    pub fn save_places(&self) {
        self.0.borrow().values().for_each(|c| places::save_now(&c.ui, c.kind));
    }

    /// A view named `<id>/<channel>`; false when it is none. One of a closed window is dropped.
    pub fn view(&self, name: &str, json: &str) -> bool {
        let Some((id, channel)) = name.split_once('/') else { return false };
        let charts = self.0.borrow();
        let Some(c) = charts.get(id) else { return true };
        views!(&c.ui, channel, json;
            "title" => ChartVms.title, "tip" => Tips.answer, "picker" => ChartVms.picker,
            "skill.head" => ChartVms.head, "skill.groups" => ChartVms.groups, "skill.split" => ChartVms.split,
            "skill.columns" => ChartVms.columns, "skill.list" => ChartVms.list,
            "cond.view" => ChartVms.cond, "cond.rows" => ChartVms.rows)
    }

    /// For snapshots: the first window whose id starts so.
    pub fn picture(&self, id: &str) -> Option<slint::SharedPixelBuffer<slint::Rgba8Pixel>> {
        self.0.borrow().iter().find(|(k, _)| k.starts_with(id))?.1.ui.window().take_snapshot().ok()
    }
}
