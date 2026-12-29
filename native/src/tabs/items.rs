use crate::*;

adopt! {
    ItemOption {};
    ItemFilter { options };
    ItemChip {};
    ItemExcludes { chips };
    ItemBar { excludes, pages };
    ItemColumn {};
    ItemTable { columns };
    ItemLine { cells };
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    if channel == "items.file" {
        export(ui, json);
        return true;
    }
    views!(ui, channel, json;
        "items.filters" => Items.filters, "items.bar" => Items.bar, "items.table" => Items.table,
        "items.rows" => Items.rows, "items.columns" => Items.columns, "items.tip" => Items.tip)
}

/// A CSV file to save.
#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct File {
    name: String,
    text: String,
}

fn export(ui: &MainWindow, json: &str) {
    let file: File = serde_json::from_str(json).unwrap_or_default();
    let ui = slint::ComponentHandle::as_weak(ui);
    // The dialog blocks, so it gets a thread of its own.
    std::thread::spawn(move || {
        let ask = dialog::Ask { title: "匯出 CSV", types: &["CSV 檔", "*.csv"], extension: "csv" };
        let Some(path) = ask.save(&file.name) else { return };
        // The byte order mark makes Excel read the file as UTF-8.
        if let Err(e) = std::fs::write(&path, format!("\u{feff}{}", file.text)) {
            eprintln!("save {path}: {e}");
            let _ = ui.upgrade_in_event_loop(|ui| slint::ComponentHandle::global::<Act>(&ui).invoke_run("items.saveFailed".into()));
        }
    });
}
