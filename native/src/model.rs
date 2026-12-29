//! Battle state, following front/src/eventActor.ts and actionCollector.ts.

use crate::protocol::{BOSS_INVINCIBLE_CC, Event, Kind, Member};
use std::collections::{HashMap, HashSet};

pub const PLACEHOLDER_PC_RACE: u32 = 10001;
pub const UNKNOWN_RACE: u32 = 0;
const FORM_CHANGE_WINDOW_SEC: i64 = 60;
/// Conditions that stop damage on a boss; see activeDps.ts.
pub const INVINCIBLE_CCS: [u32; 3] = [BOSS_INVINCIBLE_CC, 494, 277];
const BOSS_RACES: [u32; 12] = [4856, 4857, 4858, 4859, 4860, 7600, 7601, 7602, 7603, 7615, 193810, 193818];

pub fn is_pc_race(race: u32) -> bool {
    matches!(race, 8001 | 8002 | 9001 | 9002 | 10001 | 10002)
}
pub fn is_boss_race(race: u32) -> bool {
    BOSS_RACES.contains(&race)
}
/// 人偶 and other summons: their damage is the owner's own output.
fn is_summon_race(race: u32) -> bool {
    (990_000..991_000).contains(&race)
}
fn id_block(id: u64) -> u64 {
    id >> 40
}
/// Players and their pets or summons.
pub fn is_ally(id: u64) -> bool {
    matches!(id_block(id), 0x1000 | 0x1001)
}
fn prev_form(race: u32) -> Option<u32> {
    (race == 7601).then_some(7600)
}

pub const CRIT: u8 = 1;
pub const DELAYED: u8 = 2;
/// Dealt by a real pet and credited to its owner.
pub const PET: u8 = 4;

#[derive(Debug, Clone, Copy)]
pub struct Hit {
    pub attacker: u64,
    pub target: u64,
    pub damage: f64,
    pub at: u32,
    pub skill: u16,
    pub flags: u8,
}

impl Hit {
    pub fn at(&self) -> i64 {
        self.at as i64
    }
    pub fn has(&self, flag: u8) -> bool {
        self.flags & flag != 0
    }
    /// Delayed extra damage is not an attack of its own, bar three skills.
    pub fn counts(&self) -> bool {
        !self.has(DELAYED) || matches!(self.skill, 58009 | 58100 | 58101)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Toggle {
    pub at: i64,
    pub cc: u32,
    pub on: bool,
}

#[derive(Debug, Default)]
pub struct Entity {
    pub id: u64,
    pub race: u32,
    pub name: String,
    pub owner: u64,
    pub appear_at: Option<i64>,
    pub max_life: Option<f64>,
    pub life: Vec<(i64, f64)>,
    pub deaths: Vec<(i64, bool)>,
    pub down_at: Option<i64>,
    pub killed_at: Option<i64>,
    pub invincible: Vec<Toggle>,
    last_event_at: i64,
}

impl Entity {
    pub fn is_pc(&self) -> bool {
        is_pc_race(self.race)
    }
    pub fn last_life(&self) -> Option<f64> {
        self.life.last().map(|l| l.1)
    }
    fn is_on(&self, cc: u32) -> bool {
        self.invincible.iter().rev().find(|t| t.cc == cc).is_some_and(|t| t.on)
    }
    fn condition(&mut self, at: i64, cc: u32, on: bool) {
        if INVINCIBLE_CCS.contains(&cc) && self.is_on(cc) != on {
            self.invincible.push(Toggle { at, cc, on });
        }
    }
}

/// Inserts in time order, after entries of the same time.
fn insert_at<T>(list: &mut Vec<(i64, T)>, at: i64, v: T) {
    let i = list.iter().rposition(|e| e.0 <= at).map_or(0, |i| i + 1);
    list.insert(i, (at, v));
}

/// Drops entries before `t`, keeping the last of them as the state at `t`.
fn seed_before<T: Clone>(list: &mut Vec<(i64, T)>, t: i64) {
    let seed = list.iter().rfind(|e| e.0 < t).map(|e| e.1.clone());
    list.retain(|e| e.0 >= t);
    if let Some(v) = seed
        && list.first().is_none_or(|e| e.0 != t)
    {
        list.insert(0, (t, v));
    }
}

#[derive(Default)]
pub struct Model {
    /// In order of first appearance; `index` finds one by id.
    pub entities: Vec<Entity>,
    index: HashMap<u64, usize>,
    pub hits: Vec<Hit>,
    attackers: HashSet<u64>,
    pub owner: u64,
    pub owners: Vec<(i64, u64)>,
    pub parties: Vec<(i64, Vec<Member>)>,
    pub capture: Option<(bool, bool)>,
    /// Counts changes, so a view can tell whether it is up to date.
    pub version: u64,
}

impl Model {
    pub fn entity(&self, id: u64) -> Option<&Entity> {
        self.index.get(&id).map(|&i| &self.entities[i])
    }

    pub fn reset(&mut self) {
        // The web UI keeps the owner history too: it is identity, not battle data.
        *self = Model {
            owner: self.owner,
            owners: std::mem::take(&mut self.owners),
            capture: self.capture,
            version: self.version + 1,
            ..Default::default()
        };
    }

    fn get(&mut self, id: u64) -> Option<&mut Entity> {
        self.index.get(&id).map(|&i| &mut self.entities[i])
    }

    fn add(&mut self, id: u64, race: u32, name: String, at: i64) -> usize {
        let i = self.entities.len();
        self.entities.push(Entity { id, race, name, appear_at: Some(at), last_event_at: at, ..Default::default() });
        self.index.insert(id, i);
        self.end_previous_form(race, at);
        i
    }

    /// Stands in for an entity whose appear event is late or never comes.
    fn get_or_add(&mut self, id: u64, at: i64) -> &mut Entity {
        let i = match self.index.get(&id) {
            Some(&i) => i,
            None => {
                let race = if id_block(id) == 0x1000 { PLACEHOLDER_PC_RACE } else { UNKNOWN_RACE };
                self.add(id, race, format!("unknown:{id}"), at)
            }
        };
        let e = &mut self.entities[i];
        e.last_event_at = e.last_event_at.max(at);
        e
    }

    /// A boss's next form appearing counts its just-seen earlier form as killed.
    fn end_previous_form(&mut self, race: u32, at: i64) {
        let Some(prev) = prev_form(race) else { return };
        for e in &mut self.entities {
            if e.race == prev && e.killed_at.is_none() && at - e.last_event_at <= FORM_CHANGE_WINDOW_SEC {
                e.killed_at = Some(at);
            }
        }
    }

    pub fn apply(&mut self, ev: Event) {
        let Event { at, id, kind } = ev;
        self.version += 1;
        match kind {
            Kind::Reset => return self.reset(),
            Kind::Evicted(present) => return self.evict_before(at, present.as_deref()),
            Kind::Capture { game, capturing } => {
                self.capture = Some((game, capturing));
                return;
            }
            _ => {}
        }
        if let Some(e) = self.get(id) {
            e.last_event_at = e.last_event_at.max(at);
        }
        match kind {
            Kind::Appear(a) => {
                if !self.index.contains_key(&id) {
                    self.add(id, a.race_id, String::new(), at);
                }
                let e = self.get(id).unwrap();
                e.name = a.name;
                e.race = a.race_id;
                let before = e.owner;
                if a.owner_id != 0 {
                    e.owner = a.owner_id;
                }
                let (owner, summon) = (e.owner, is_summon_race(e.race));
                if owner != 0 && owner != before {
                    self.reattribute(id, owner, !summon);
                }
                self.end_previous_form(a.race_id, at);
            }
            Kind::Damage(d) => {
                let a = self.get_or_add(id, at);
                let (owner, pet) = (a.owner, !is_summon_race(a.race));
                let t = self.get_or_add(d.target_id, at);
                if d.is_finish {
                    t.killed_at = Some(at);
                }
                let mut flags = if d.is_critical { CRIT } else { 0 };
                if d.is_delayed {
                    flags |= DELAYED;
                }
                let mut attacker = id;
                if owner != 0 {
                    attacker = owner;
                    if pet {
                        flags |= PET;
                    }
                }
                self.attackers.insert(attacker);
                self.hits.push(Hit { attacker, target: d.target_id, damage: d.damage, at: at as u32, skill: d.skill_id, flags });
            }
            Kind::Invincible(on) => self.get_or_add(id, at).condition(at, BOSS_INVINCIBLE_CC, on),
            // Like the web UI, a condition ahead of its entity's appear event is dropped.
            Kind::ConditionOn(cc) => {
                if let Some(e) = self.get(id) {
                    e.condition(at, cc, true);
                }
            }
            Kind::ConditionOff(cc) => {
                if let Some(e) = self.get(id) {
                    e.condition(at, cc, false);
                }
            }
            Kind::MaxLife(v) => self.get_or_add(id, at).max_life = Some(v),
            Kind::Life(v) => insert_at(&mut self.get_or_add(id, at).life, at, v),
            Kind::Down => {
                let e = self.get_or_add(id, at);
                e.down_at = Some(e.down_at.map_or(at, |d| d.min(at)));
            }
            Kind::Death(dead) => insert_at(&mut self.get_or_add(id, at).deaths, at, dead),
            Kind::Owner => {
                self.owner = id;
                self.add_owner(at, id);
            }
            Kind::Party(members) => {
                for m in &members {
                    if !self.index.contains_key(&m.id) {
                        self.add(m.id, PLACEHOLDER_PC_RACE, m.name.clone(), at);
                    }
                }
                self.add_party(at, members);
            }
            Kind::Touch | Kind::Reset | Kind::Evicted(_) | Kind::Capture { .. } => {}
        }
    }

    fn add_owner(&mut self, at: i64, id: u64) {
        let h = &mut self.owners;
        let i = h.iter().position(|o| o.0 > at).unwrap_or(h.len());
        if i > 0 && h[i - 1].1 == id {
            return;
        }
        if h.get(i).is_some_and(|o| o.1 == id) {
            h[i].0 = at;
        } else {
            h.insert(i, (at, id));
        }
    }

    fn add_party(&mut self, at: i64, members: Vec<Member>) {
        let h = &mut self.parties;
        let i = h.iter().position(|p| p.0 > at).unwrap_or(h.len());
        if i > 0 && h[i - 1].1 == members {
            return;
        }
        if h.get(i).is_some_and(|p| p.1 == members) {
            h[i].0 = at;
        } else {
            h.insert(i, (at, members));
        }
    }

    /// Credits damage recorded before a pet's or summon's owner was known.
    fn reattribute(&mut self, from: u64, to: u64, pet: bool) {
        if !self.attackers.remove(&from) {
            return;
        }
        for h in self.hits.iter_mut().filter(|h| h.attacker == from) {
            h.attacker = to;
            h.flags = if pet { h.flags | PET } else { h.flags & !PET };
        }
        self.attackers.insert(to);
    }

    /// Drops what is older than `t`; `present` lists the entities the server still knows.
    fn evict_before(&mut self, t: i64, present: Option<&[u64]>) {
        self.hits.retain(|h| h.at() >= t);
        self.hits.shrink_to_fit();
        self.attackers = self.hits.iter().map(|h| h.attacker).collect();
        seed_before(&mut self.owners, t);
        seed_before(&mut self.parties, t);
        if let Some(present) = present {
            let mut keep: HashSet<u64> = present.iter().copied().collect();
            keep.insert(self.owner);
            keep.extend(self.owners.iter().map(|o| o.1));
            keep.extend(self.parties.last().iter().flat_map(|p| p.1.iter().map(|m| m.id)));
            self.entities.retain(|e| e.last_event_at >= t || keep.contains(&e.id));
            self.index = self.entities.iter().enumerate().map(|(i, e)| (e.id, i)).collect();
        }
        for e in &mut self.entities {
            seed_before(&mut e.life, t);
            seed_before(&mut e.deaths, t);
            let on: Vec<u32> = INVINCIBLE_CCS
                .into_iter()
                .filter(|cc| e.invincible.iter().rev().find(|x| x.at < t && x.cc == *cc).is_some_and(|x| x.on))
                .collect();
            e.invincible.retain(|x| x.at >= t);
            e.invincible.splice(0..0, on.into_iter().map(|cc| Toggle { at: t, cc, on: true }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::parse_event;

    const ME: &str = "4503599630207674";
    const PET_ID: &str = "4504699138998274";
    const MOB: &str = "4767482420362334";

    fn feed(m: &mut Model, lines: &[String]) {
        for l in lines {
            if let Some(e) = parse_event(l).unwrap() {
                m.apply(e);
            }
        }
    }
    fn hit(at: i64, from: &str, dmg: f64) -> String {
        format!(r#"{{"EventId":3,"At":{at},"Id":"{from}","TargetId":"{MOB}","SkillId":1,"Damage":{dmg},"IsCritical":false,"IsDelayed":false}}"#)
    }
    fn appear(at: i64, id: &str, race: u32, owner: &str) -> String {
        format!(r#"{{"EventId":1,"At":{at},"Id":"{id}","Name":"x","RaceId":{race},"OwnerId":"{owner}"}}"#)
    }

    #[test]
    fn a_late_owner_takes_over_pet_damage() {
        let mut m = Model::default();
        feed(&mut m, &[hit(1, PET_ID, 5.0), appear(2, PET_ID, 123, ME), hit(3, PET_ID, 7.0)]);
        assert!(m.hits.iter().all(|h| h.attacker == ME.parse::<u64>().unwrap() && h.has(PET)));
    }

    #[test]
    fn a_summon_counts_as_the_owner() {
        let mut m = Model::default();
        feed(&mut m, &[hit(1, PET_ID, 5.0), appear(2, PET_ID, 990_001, ME), hit(3, PET_ID, 7.0)]);
        assert!(m.hits.iter().all(|h| h.attacker == ME.parse::<u64>().unwrap() && !h.has(PET)));
    }

    #[test]
    fn unknown_entities_get_a_stand_in_race() {
        let mut m = Model::default();
        feed(&mut m, &[hit(1, ME, 5.0)]);
        assert!(m.entity(ME.parse().unwrap()).unwrap().is_pc());
        assert_eq!(m.entity(MOB.parse().unwrap()).unwrap().race, UNKNOWN_RACE);
    }

    #[test]
    fn a_condition_ahead_of_its_entity_is_dropped() {
        let mut m = Model::default();
        feed(&mut m, &[
            format!(r#"{{"EventId":4,"At":1,"Id":"{MOB}","CCId":91000,"Params":{{}}}}"#),
            appear(1, MOB, 7617, ""),
        ]);
        assert!(m.entity(MOB.parse().unwrap()).unwrap().invincible.is_empty());
    }

    #[test]
    fn eviction_keeps_the_running_state() {
        let mut m = Model::default();
        feed(&mut m, &[appear(1, MOB, 7600, ""), hit(5, ME, 1.0)]);
        feed(&mut m, &[
            format!(r#"{{"EventId":4,"At":6,"Id":"{MOB}","CCId":494,"Params":{{}}}}"#),
            hit(20, ME, 2.0),
            format!(r#"{{"EventId":-5,"At":10,"Id":"0","Present":["{MOB}"]}}"#),
        ]);
        assert_eq!(m.hits.len(), 1);
        assert_eq!(m.entity(MOB.parse().unwrap()).unwrap().invincible, [Toggle { at: 10, cc: 494, on: true }]);
    }

    #[test]
    fn eviction_drops_quiet_entities_the_server_forgot() {
        let mut m = Model::default();
        feed(&mut m, &[
            appear(1, MOB, 5, ""),
            appear(30, ME, 10001, ""),
            r#"{"EventId":-5,"At":10,"Id":"0","Present":[]}"#.into(),
        ]);
        assert!(m.entity(MOB.parse().unwrap()).is_none());
        assert!(m.entity(ME.parse().unwrap()).is_some());
    }
}
