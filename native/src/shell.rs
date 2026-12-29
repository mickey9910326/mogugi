//! The frame of the main window: status bar, tabs, menu, messages and updates.

use crate::{AppVm, ImportVm, LicenseVm, MainWindow, MenuRow, MenuVm, Shell, UpdateVm, adopt, forward_actions, views};
use mogugi_native::engine::Engine;
use slint::ComponentHandle;

adopt! {
    AppVm {};
    ImportVm {};
    LicenseVm {};
    MenuVm { items };
    MenuRow {};
}

pub fn wire(ui: &MainWindow, engine: &Engine) {
    forward_actions!(ui, engine, Shell);
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    if channel == "update" {
        ui.global::<Shell>().set_update(update(json));
        return true;
    }
    views!(ui, channel, json;
        "app" => Shell.app, "toasts" => Shell.toasts, "menu" => Shell.menu,
        "license" => Shell.license, "import" => Shell.importing)
}

/// Only what the user can act on shows; a failed check stays quiet.
fn update(json: &str) -> UpdateVm {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let s = &v["status"];
    let text = |v: &serde_json::Value| v.as_str().unwrap_or("").to_owned();
    let app = &s["available"]["app"];
    let kind = match s["state"].as_str().unwrap_or("") {
        "available" | "ready" => "available",
        k @ ("downloading" | "applying") => k,
        "error" if v["started"] == true => "error",
        _ => "",
    };
    let title = match app["version"].as_str() {
        Some(v) if !v.is_empty() => format!("mogugi 有新版 v{v}"),
        _ => format!("遊戲資料有更新（{}）", text(&s["available"]["data"]["source"])),
    };
    let (done, total) = (s["progress"]["done"].as_f64().unwrap_or(0.0), s["progress"]["total"].as_f64().unwrap_or(0.0));
    UpdateVm {
        kind: kind.into(),
        title: title.into(),
        percent: if total > 0.0 { (done * 100.0 / total).min(100.0) as i32 } else { 0 },
        error: text(&s["error"]).into(),
        notes: text(&app["notes"]).into(),
    }
}
