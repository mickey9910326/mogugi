//! The `/ws` events this UI reads; every other event is skipped unparsed.

use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;
use std::borrow::Cow;

/// Entity ids are decimal strings on the wire; "" (no entity) is 0.
fn id<'de, D: Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    let s: Cow<'de, str> = Deserialize::deserialize(d)?;
    Ok(s.parse().unwrap_or(0))
}

fn ids<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Vec<u64>>, D::Error> {
    let v: Option<Vec<Cow<'de, str>>> = Deserialize::deserialize(d)?;
    Ok(v.map(|v| v.iter().filter_map(|s| s.parse().ok()).collect()))
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Head {
    event_id: i32,
    #[serde(default)]
    at: i64,
    #[serde(default, deserialize_with = "id")]
    id: u64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Member {
    #[serde(deserialize_with = "id")]
    pub id: u64,
    pub name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Appear {
    pub name: String,
    pub race_id: u32,
    #[serde(default, deserialize_with = "id")]
    pub owner_id: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Damage {
    #[serde(deserialize_with = "id")]
    pub target_id: u64,
    pub skill_id: u16,
    pub damage: f64,
    #[serde(default)]
    pub is_critical: bool,
    #[serde(default)]
    pub is_delayed: bool,
    #[serde(default)]
    pub is_finish: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Fields<'a> {
    #[serde(default, rename = "CCId")]
    cc_id: u32,
    #[serde(default)]
    max_life: f64,
    #[serde(default)]
    life: f64,
    #[serde(default)]
    dead: bool,
    #[serde(default)]
    on: bool,
    #[serde(default, borrow)]
    reason: Cow<'a, str>,
    #[serde(default, deserialize_with = "ids")]
    present: Option<Vec<u64>>,
    #[serde(default)]
    game_detected: bool,
    #[serde(default)]
    capturing: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Party {
    members: Option<Vec<Member>>,
}

pub enum Kind {
    Appear(Appear),
    Damage(Damage),
    ConditionOn(u32),
    ConditionOff(u32),
    /// The boss-invincible flag as older logs carry it.
    Invincible(bool),
    MaxLife(f64),
    Life(f64),
    Down,
    Death(bool),
    Owner,
    Party(Vec<Member>),
    /// The event source switched between live capture and a replay.
    Reset,
    Evicted(Option<Vec<u64>>),
    Capture { game: bool, capturing: bool },
    /// Read only for its time: any event keeps its entity from being evicted.
    Touch,
}

pub struct Event {
    pub at: i64,
    pub id: u64,
    pub kind: Kind,
}

/// The synthetic condition of the boss-invincible flag.
pub const BOSS_INVINCIBLE_CC: u32 = 91000;

pub fn parse_event(text: &str) -> serde_json::Result<Option<Event>> {
    let h: Head = serde_json::from_str(text)?;
    let fields = || serde_json::from_str::<Fields>(text);
    let kind = match h.event_id {
        1 => Kind::Appear(serde_json::from_str(text)?),
        3 => Kind::Damage(serde_json::from_str(text)?),
        4 => Kind::ConditionOn(fields()?.cc_id),
        5 => Kind::ConditionOff(fields()?.cc_id),
        14 => Kind::Owner,
        20 => Kind::MaxLife(fields()?.max_life),
        21 => Kind::Down,
        22 => {
            let f = fields()?;
            Kind::Capture { game: f.game_detected, capturing: f.capturing }
        }
        26 => Kind::Life(fields()?.life),
        27 => Kind::Death(fields()?.dead),
        28 => Kind::Invincible(fields()?.on),
        46 => Kind::Party(serde_json::from_str::<Party>(text)?.members.unwrap_or_default()),
        -2 => match &*fields()?.reason {
            "replay" | "live" => Kind::Reset,
            _ => return Ok(None),
        },
        -5 => Kind::Evicted(fields()?.present),
        // Handled apart from the battle events by the web UI, so no touch.
        23 | 24 | 30 | 31 | 45 => return Ok(None),
        n if n < 0 => return Ok(None),
        _ => Kind::Touch,
    };
    Ok(Some(Event { at: h.at, id: h.id, kind }))
}

/// Parses one WS message; an event that does not parse is counted, not fatal.
pub fn parse_batch(text: &str, mut each: impl FnMut(Event)) -> serde_json::Result<usize> {
    let raw: Vec<&RawValue> = serde_json::from_str(text)?;
    let mut bad = 0;
    for r in raw {
        match parse_event(r.get()) {
            Ok(Some(e)) => each(e),
            Ok(None) => {}
            Err(_) => bad += 1,
        }
    }
    Ok(bad)
}
