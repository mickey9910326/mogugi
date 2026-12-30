//! The frame of the main window: status bar, tabs, menu, messages and updates.

use crate::*;

adopt! {
    AppVm {};
    ImportVm {};
    LicenseVm {};
    MenuVm { items };
    MenuRow {};
    TipVm {};
    Cell {};
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    if channel == "update" {
        ui.global::<Shell>().set_update(update(json));
        return true;
    }
    views!(ui, channel, json;
        "app" => Shell.app, "tip" => Tips.answer, "toasts" => Shell.toasts, "menu" => Shell.menu,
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
    let version = text(&app["version"]);
    let (name, title) = if version.is_empty() {
        ("遊戲資料更新".to_owned(), format!("遊戲資料有更新（{}）", text(&s["available"]["data"]["source"])))
    } else {
        (format!("v{version}"), format!("有新版 v{version}"))
    };
    let (done, total) = (s["progress"]["done"].as_f64().unwrap_or(0.0), s["progress"]["total"].as_f64().unwrap_or(0.0));
    UpdateVm {
        kind: kind.into(),
        title: title.into(),
        name: name.into(),
        app: !version.is_empty(),
        percent: if total > 0.0 { (done * 100.0 / total).min(100.0) as i32 } else { 0 },
        error: text(&s["error"]).into(),
        notes: text(&app["notes"]).into(),
    }
}

#[cfg(test)]
#[test]
fn an_update_shows_when_the_user_can_act_on_it() {
    let u = update(r#"{"status":{"state":"available","available":{"app":{"version":"0.9.0","notes":"n"}}}}"#);
    assert_eq!((u.kind.as_str(), u.name.as_str(), u.app), ("available", "v0.9.0", true));
    let u = update(r#"{"status":{"state":"ready","available":{"data":{"source":"v176"}}}}"#);
    assert_eq!((u.kind.as_str(), u.title.as_str(), u.app), ("available", "遊戲資料有更新（v176）", false));
    assert_eq!(update(r#"{"started":false,"status":{"state":"error"}}"#).kind, "");
    assert_eq!(update(r#"{"started":true,"status":{"state":"error"}}"#).kind, "error");
}
