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

/// Forwards the `act` callbacks of a global to the scripts, prefixed when `$prefix` is not empty.
#[macro_export]
macro_rules! forward_actions {
    ($ui:expr, $engine:expr, $global:ident) => {{
        let g = slint::ComponentHandle::global::<$crate::$global>($ui);
        let e = $engine.clone();
        g.on_act(move |name, arg| e.call_raw(&name, &arg));
        let e = $engine.clone();
        g.on_act_text(move |name, arg| e.call(&name, arg.as_str()));
        let e = $engine.clone();
        g.on_act_int(move |name, arg| e.call(&name, arg));
        let e = $engine.clone();
        g.on_act_bool(move |name, arg| e.call(&name, arg));
    }};
}
