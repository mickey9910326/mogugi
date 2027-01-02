use crate::*;
use slint::ComponentHandle;

adopt! {
    OsPage { pages };
    OsBar {};
    OsMemberCell {};
    OsMember { cells };
    OsColor {};
    OsBg {};
    OsGeneral { colors, columns, party, filtered };
    OsSize { options };
    OsNamed {};
    OsDps { font, columns, top, preview };
    OsLook { follow_options, size, text, names, preview };
    OsChip {};
    OsPart {};
    OsToken {};
    OsNotice { text_parts, voice_parts };
    OsReminder { parts, tokens };
    OsItem { watch, arcana, mate, tones, notices };
    OsBlock { look, items };
    OsPreview { layer };
    OsField { font, colors, preview };
    OsSpoken {};
    OsSection { who, blocks, burst, preview, fields };
    OsPick {};
    OsPicker { views, sources, items };
    OsCc {};
    OsCond { cc };
    OsEditor { cc, conds, text_parts, voice_parts };
    OsRule { editor };
    OsFound {};
    OsVoiceModel {};
    OsAiVoice { models, speakers, space };
    OsSpace {};
    OsAlerts { swatches, size, rows, preview, voices, ai, kinds, targets, modes, joins, rules, found };
    OsExport {};
    OsRegion {};
    OsImport { rows };
}

pub fn apply(ui: &MainWindow, channel: &str, json: &str) -> bool {
    if channel == "overlay.file" {
        file(ui, json);
        return true;
    }
    if channel == "overlay.soundAsk" {
        sound(ui, json);
        return true;
    }
    views!(ui, channel, json;
        "overlay.page" => OverlayPage.page, "overlay.bar" => OverlayPage.bar, "overlay.general" => OverlayPage.general,
        "overlay.dps" => OverlayPage.dps, "overlay.section" => OverlayPage.section, "overlay.picker" => OverlayPage.picker,
        "overlay.alerts" => OverlayPage.alerts, "overlay.export" => OverlayPage.export_box, "overlay.import" => OverlayPage.import_box)
}

/// A file to write or to read for the share code; `n` counts the requests.
#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct FileAsk {
    n: u32,
    save: bool,
    name: String,
    text: String,
    max: u64,
}

fn file(ui: &MainWindow, json: &str) {
    let ask: FileAsk = serde_json::from_str(json).unwrap_or_default();
    if ask.n == 0 {
        return;
    }
    let ui = ui.as_weak();
    // The dialog blocks, so it gets a thread of its own.
    std::thread::spawn(move || {
        let title = if ask.save { "匯出 overlay 設定" } else { "匯入 overlay 設定" };
        let dialog = dialog::Ask { title, types: &["文字檔", "*.txt"], extension: "txt" };
        let Some(path) = (if ask.save { dialog.save(&ask.name) } else { dialog.open() }) else { return };
        if ask.save {
            if let Err(e) = std::fs::write(&path, &ask.text) {
                eprintln!("save {path}: {e}");
            }
            return;
        }
        let big = std::fs::metadata(&path).is_ok_and(|m| m.len() > ask.max);
        let text = if big { String::new() } else { std::fs::read_to_string(&path).unwrap_or_else(|_| "?".into()) };
        let _ = ui.upgrade_in_event_loop(move |ui| {
            let act = ui.global::<Act>();
            if big {
                act.invoke_run("ovset.fileBig".into());
            } else {
                act.invoke_text("ovset.fileText".into(), text.into());
            }
        });
    });
}

/// A .wav for the rule or the mechanic `target`; `n` counts the requests.
#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct SoundAsk {
    n: u32,
    target: String,
}

fn sound(ui: &MainWindow, json: &str) {
    let ask: SoundAsk = serde_json::from_str(json).unwrap_or_default();
    if ask.n == 0 {
        return;
    }
    let ui = ui.as_weak();
    std::thread::spawn(move || {
        let dialog = dialog::Ask { title: "選擇音檔", types: &["音檔", "*.wav"], extension: "wav" };
        let Some(path) = dialog.open() else { return };
        let big = std::fs::metadata(&path).is_ok_and(|m| m.len() > mogugi_native::speech::MAX_WAV);
        let _ = ui.upgrade_in_event_loop(move |ui| {
            let act = ui.global::<Act>();
            if big {
                act.invoke_text("ovset.soundBig".into(), ask.target.into());
            } else {
                act.invoke_pair("ovset.soundPicked".into(), ask.target.into(), path.into());
            }
        });
    });
}
