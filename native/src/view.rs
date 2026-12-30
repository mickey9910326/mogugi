//! Puts the JSON views of the scripts into the Slint globals.

use slint::{Model, ModelRc, VecModel};

/// Moves the lists of the old value into the new one and changes only the rows
/// that differ, so scroll positions, hovers and unchanged rows survive.
pub trait Adopt: Sized {
    fn adopt(&mut self, _old: &Self) {}
}
macro_rules! plain { ($($t:ty),*) => { $(impl Adopt for $t {})* } }
plain!(bool, i32, f32, slint::SharedString, slint::Color);

impl<T: Adopt + Clone + PartialEq + 'static> Adopt for ModelRc<T> {
    fn adopt(&mut self, old: &Self) {
        let Some(list) = old.as_any().downcast_ref::<VecModel<T>>() else { return };
        let (have, want) = (list.row_count(), self.row_count());
        for (i, mut row) in self.iter().enumerate() {
            let Some(before) = list.row_data(i) else {
                list.push(row);
                continue;
            };
            row.adopt(&before);
            if row != before {
                list.set_row_data(i, row);
            }
        }
        for i in (want..have).rev() {
            list.remove(i);
        }
        *self = old.clone();
    }
}

/// `adopt!(Vm { rows, tabs });` names the fields of a view struct that are
/// lists or structs with lists. Structs in a list need a line as well: `adopt!(Row {});`
#[macro_export]
macro_rules! adopt {
    ($($t:ty { $($f:ident),* $(,)? });* $(;)?) => { $(
        impl $crate::view::Adopt for $t {
            #[allow(unused_variables)]
            fn adopt(&mut self, old: &Self) { $( $crate::view::Adopt::adopt(&mut self.$f, &old.$f); )* }
        }
    )* };
}

/// Reads one view; `null` is the empty value. A mismatch is a bug worth seeing in the log.
pub fn read<T: serde::de::DeserializeOwned + Default + Adopt>(channel: &str, json: &str, old: &T) -> Option<T> {
    match serde_json::from_str::<Option<T>>(json) {
        Ok(v) => {
            let mut v = v.unwrap_or_default();
            v.adopt(old);
            Some(v)
        }
        Err(e) => {
            eprintln!("view {channel}: {e}");
            None
        }
    }
}

/// `views!(ui, channel, json; "battle" => Battle.vm, …)`: true when one matched.
/// `Battle.vm` is the property `vm` of the global `Battle`.
#[macro_export]
macro_rules! views {
    ($ui:expr, $channel:expr, $json:expr; $($name:literal => $global:ident . $prop:ident),* $(,)?) => { paste::paste! {
        match $channel {
            $($name => {
                let g = slint::ComponentHandle::global::<$crate::$global>($ui);
                if let Some(v) = $crate::view::read($name, $json, &g.[<get_ $prop>]()) {
                    g.[<set_ $prop>](v);
                }
                true
            })*
            _ => false,
        }
    } };
}

/// Every window has globals of its own, so each new one is told the font.
pub fn use_font<'a, T: slint::ComponentHandle>(ui: &'a T)
where
    crate::Theme<'a>: slint::Global<'a, T>,
{
    ui.global::<crate::Theme>().set_font(mogugi_native::fonts::current().into());
}

/// Connects what every window with script content has: actions, tooltips and drawings.
/// The actions of a chart window start with its prefix.
#[macro_export]
macro_rules! wire_common {
    ($ui:expr, $engine:expr) => {
        $crate::wire_common!($ui, $engine, "")
    };
    ($ui:expr, $engine:expr, $prefix:expr) => {{
        let ui = $ui;
        let a = slint::ComponentHandle::global::<$crate::Act>(ui);
        let engine = $engine.clone();
        let prefix = String::from($prefix);
        let (e, p) = (engine.clone(), prefix.clone());
        a.on_run(move |n| e.call_raw(&format!("{p}{n}"), ""));
        let send = std::rc::Rc::new(move |n: slint::SharedString, v: serde_json::Value| engine.call(&format!("{prefix}{n}"), v));
        let e = send.clone();
        a.on_text(move |n, v| e(n, v.as_str().into()));
        let e = send.clone();
        a.on_int(move |n, v| e(n, v.into()));
        let e = send.clone();
        a.on_flag(move |n, v| e(n, v.into()));
        let e = send.clone();
        a.on_pair(move |n, a, b| e(n, serde_json::json!([a.as_str(), b.as_str()])));
        let e = send.clone();
        a.on_at(move |n, key, x, y| e(n, serde_json::json!({ "key": key.as_str(), "x": x, "y": y })));
        let e = send.clone();
        a.on_range(move |n, a, b| e(n, serde_json::json!([a, b])));
        let e = send;
        a.on_move(move |n, key, a, b| e(n, serde_json::json!({ "key": key.as_str(), "from": a, "to": b })));
        $crate::plot::wire(&slint::ComponentHandle::global::<$crate::Plot>(ui));
        $crate::icons::wire(&slint::ComponentHandle::global::<$crate::GameIcons>(ui));
        $crate::view::use_font(ui);
    }};
}
