//! The battle tab's numbers. Each function follows the web UI module named
//! beside it; tests/parity.rs compares the results.

use crate::model::{CRIT, Entity, Hit, INVINCIBLE_CCS, Model, PET, is_ally, is_boss_race};
use std::collections::{BTreeMap, HashMap, HashSet};

const OPENING_SEC: i64 = 5;
const MIN_INVINCIBLE_SEC: i64 = 2;
/// Width of the rolling window the DPS chart sums over.
pub const WINDOW_SEC: f64 = 15.0;

/// Seconds, half-open.
pub type Span = (i64, i64);

fn sum(hits: &[Hit]) -> f64 {
    hits.iter().fold(0.0, |s, h| s + h.damage)
}

/// Total over first-to-last hit (battleStats.ts dpsOf).
fn dps_of(total: f64, hits: &[Hit]) -> f64 {
    match hits {
        [a, .., b] if b.at() > a.at() => total / (b.at() - a.at()) as f64,
        _ => 0.0,
    }
}

fn span_of<'a>(hits: impl Iterator<Item = &'a Hit>) -> Option<Span> {
    hits.fold(None, |s, h| match s {
        None => Some((h.at(), h.at())),
        Some((a, b)) => Some((a.min(h.at()), b.max(h.at()))),
    })
}

fn merge(mut spans: Vec<Span>) -> Vec<Span> {
    spans.sort();
    let mut out: Vec<Span> = Vec::new();
    for s in spans {
        match out.last_mut() {
            Some(l) if s.0 <= l.1 => l.1 = l.1.max(s.1),
            _ => out.push(s),
        }
    }
    out
}

/// When the boss takes no damage (activeDps.ts invincibleWindows).
fn invincible_spans(e: &Entity, end: i64) -> Vec<Span> {
    let mut toggles = e.invincible.clone();
    toggles.sort_by_key(|t| t.at);
    let mut open = [None; INVINCIBLE_CCS.len()];
    let mut spans = Vec::new();
    for t in toggles {
        let slot = &mut open[INVINCIBLE_CCS.iter().position(|c| *c == t.cc).unwrap()];
        if t.on {
            slot.get_or_insert(t.at);
        } else if let Some(a) = slot.take() {
            spans.push((a, t.at));
        }
    }
    spans.extend(open.into_iter().flatten().map(|a| (a, end)));
    let mut out = merge(spans);
    out.retain(|s| s.1 - s.0 >= MIN_INVINCIBLE_SEC);
    out
}

fn death_spans(e: &Entity, end: i64) -> Vec<Span> {
    let mut out = Vec::new();
    let mut from = None;
    for &(at, dead) in &e.deaths {
        if dead {
            from.get_or_insert(at);
        } else if let Some(a) = from.take() {
            out.push((a, at));
        }
    }
    out.extend(from.map(|a| (a, end)));
    out
}

fn excluded(at: i64, spans: &[Span]) -> bool {
    spans.iter().any(|s| at >= s.0 && at < s.1)
}

#[derive(Debug, Clone)]
pub struct Skill {
    pub id: u16,
    pub damage: f64,
    pub count: u32,
    pub crits: u32,
    pub max: f64,
    pub dps: f64,
    pub active_dps: Option<f64>,
    pub share: f64,
}

#[derive(Debug, Clone)]
pub struct Player {
    pub id: u64,
    pub total: f64,
    pub dps: f64,
    pub active_dps: Option<f64>,
    pub active_sec: Option<i64>,
    pub share: f64,
    pub skills: Vec<Skill>,
}

#[derive(Debug, Clone)]
pub struct Series {
    pub id: u64,
    pub points: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Boss {
    pub life: f64,
    pub max_life: f64,
    pub pct: Option<f64>,
    pub dead: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Fight {
    pub span: Option<Span>,
    pub players: Vec<Player>,
    pub boss: Option<Boss>,
    /// Damage of everyone listed.
    pub total: f64,
    pub party_dps: f64,
}

/// Targets by damage, players and their pets left out; id 0 is all of them (targets.ts).
pub fn targets(m: &Model) -> Vec<(u64, f64)> {
    let mut totals: HashMap<u64, (usize, f64)> = HashMap::new();
    let mut all = 0.0;
    for h in &m.hits {
        all += h.damage;
        let n = totals.len();
        totals.entry(h.target).or_insert((n, 0.0)).1 += h.damage;
    }
    let mut list: Vec<_> = totals.into_iter().filter(|t| !is_ally(t.0)).collect();
    // Equal totals keep the order the targets were first hit in.
    list.sort_by(|a, b| b.1.1.total_cmp(&a.1.1).then(a.1.0.cmp(&b.1.0)));
    std::iter::once((0, all)).chain(list.into_iter().map(|(id, (_, t))| (id, t))).collect()
}

/// The boss that appeared last (targets.ts titleBoss).
pub fn latest_boss(m: &Model) -> Option<u64> {
    let mut best: Option<&Entity> = None;
    for e in m.entities.iter().filter(|e| is_boss_race(e.race)) {
        if best.is_none_or(|b| e.appear_at > b.appear_at) {
            best = Some(e);
        }
    }
    best.map(|e| e.id)
}

/// Everyone on the roster during the fight plus the local player; None when
/// the stream carries no roster (BattleTab.vue fightMembers).
fn members(m: &Model, span: Option<Span>) -> Option<HashSet<u64>> {
    if m.parties.is_empty() {
        return None;
    }
    let (start, end) = span.unwrap_or((i64::MIN, i64::MAX));
    let mut out = HashSet::new();
    let mut before = None;
    for (at, list) in &m.parties {
        if *at <= start {
            before = Some(list);
        } else if *at <= end {
            out.extend(list.iter().map(|p| p.id));
        }
    }
    out.extend(before.into_iter().flatten().map(|p| p.id));
    let me = span.map(|s| owner_at(m, s.0)).filter(|&id| id != 0).unwrap_or(m.owner);
    if me != 0 {
        out.insert(me);
    }
    Some(out)
}

/// The local player at `at`; before the first change, the first one.
pub fn owner_at(m: &Model, at: i64) -> u64 {
    let i = m.owners.iter().position(|o| o.0 > at).unwrap_or(m.owners.len());
    m.owners.get(i.saturating_sub(1)).map_or(0, |o| o.1)
}

/// Each player's hits on the target (0 = all).
fn hits_by_player(m: &Model, target: u64) -> HashMap<u64, Vec<Hit>> {
    let mut by: HashMap<u64, Vec<Hit>> = HashMap::new();
    for h in m.hits.iter().filter(|h| target == 0 || h.target == target) {
        by.entry(h.attacker).or_default().push(*h);
    }
    by.retain(|id, _| m.entity(*id).is_some_and(Entity::is_pc));
    by
}

fn fight_span(by: &HashMap<u64, Vec<Hit>>) -> Option<Span> {
    span_of(by.values().flatten())
}

pub fn fight(m: &Model, target: u64) -> Fight {
    fight_and_series(m, target, None).0
}

/// The player list and, with a stride, the chart lines (the party first, as id 0).
pub fn fight_and_series(m: &Model, target: u64, points: Option<usize>) -> (Fight, Vec<Series>) {
    let mut by = hits_by_player(m, target);
    if let Some(keep) = members(m, fight_span(&by)) {
        by.retain(|id, _| keep.contains(id));
    }
    let span = fight_span(&by);
    let listed = members(m, span);
    let target_entity = m.entity(target);
    let end = span.map_or(0, |s| s.1);
    let invincible = target_entity.filter(|_| span.is_some()).map_or(vec![], |t| invincible_spans(t, end));

    let mut players = Vec::new();
    let none = Vec::new();
    for e in m.entities.iter().filter(|e| e.is_pc()) {
        if listed.as_ref().is_some_and(|l| !l.contains(&e.id)) {
            continue;
        }
        let hits = by.get(&e.id).unwrap_or(&none);
        let total = sum(hits);
        // A roster member is listed without damage as well.
        if total <= 0.0 && listed.is_none() {
            continue;
        }
        let out = span.map_or(vec![], |(start, end)| {
            let mut s = vec![(start, start + OPENING_SEC)];
            s.extend(&invincible);
            s.extend(death_spans(e, end));
            merge(s)
        });
        let active_sec = match &hits[..] {
            [a, .., b] => {
                let cut: i64 = out.iter().map(|x| (b.at().min(x.1) - a.at().max(x.0)).max(0)).sum();
                Some((b.at() - a.at() - cut).max(0)).filter(|&s| s > 0)
            }
            _ => None,
        };
        let active = |hits: &[Hit]| {
            let d = hits.iter().filter(|h| !excluded(h.at(), &out)).fold(0.0, |s, h| s + h.damage);
            active_sec.map(|s| d / s as f64)
        };
        players.push(Player {
            id: e.id,
            total,
            dps: dps_of(total, hits),
            active_dps: active(hits),
            active_sec,
            share: 0.0,
            skills: skills(hits, total, active),
        });
    }
    players.sort_by(|a, b| b.total.total_cmp(&a.total));
    let total = players.iter().fold(0.0, |s, p| s + p.total);
    for p in &mut players {
        p.share = if total > 0.0 { p.total / total } else { 0.0 };
    }
    let sec = span.map_or(0, |s| s.1 - s.0);
    let series = match (points, span) {
        (Some(n), Some((start, _))) if n > 0 => {
            let stride = (sec / n as i64 + 1) as f64;
            let mut all: Vec<Hit> = Vec::with_capacity(by.values().map(Vec::len).sum());
            let mut own = Vec::new();
            for p in &players {
                if let Some(h) = by.get(&p.id) {
                    all.extend(h);
                    own.push(Series { id: p.id, points: rolling(h, start, stride) });
                }
            }
            own.insert(0, Series { id: 0, points: rolling(&all, start, stride) });
            own
        }
        _ => vec![],
    };
    let boss = target_entity.filter(|t| is_boss_race(t.race)).and_then(|t| boss(t, dealt(m, target)));
    let party_dps = if sec > 0 { total / sec as f64 } else { 0.0 };
    (Fight { span, players, boss, total, party_dps }, series)
}

fn dealt(m: &Model, target: u64) -> f64 {
    m.hits.iter().filter(|h| h.target == target).fold(0.0, |s, h| s + h.damage)
}

/// skillRows.ts with pet damage hidden, which is the default there.
fn skills(hits: &[Hit], total: f64, active: impl Fn(&[Hit]) -> Option<f64>) -> Vec<Skill> {
    let mut by: BTreeMap<u16, Vec<Hit>> = BTreeMap::new();
    for h in hits.iter().filter(|h| !h.has(PET)) {
        by.entry(h.skill).or_default().push(*h);
    }
    let mut out: Vec<Skill> = by
        .into_iter()
        .map(|(id, hits)| {
            let damage = sum(&hits);
            let counted = || hits.iter().filter(|h| h.counts());
            Skill {
                id,
                damage,
                count: counted().count() as u32,
                crits: counted().filter(|h| h.has(CRIT)).count() as u32,
                max: counted().map(|h| h.damage).fold(0.0, f64::max),
                dps: dps_of(damage, &hits),
                active_dps: active(&hits),
                share: if total > 0.0 { damage / total } else { 0.0 },
            }
        })
        .filter(|s| s.damage > 0.0)
        .collect();
    out.sort_by(|a, b| b.damage.total_cmp(&a.damage));
    out
}

/// bossInfo.ts at the latest moment.
fn boss(t: &Entity, dealt: f64) -> Option<Boss> {
    let sampled = t.last_life();
    let max_life = t.max_life.unwrap_or(0.0);
    if max_life == 0.0 && sampled.is_none() {
        return None;
    }
    // A positive sample after the down is a fake death.
    let down = t.down_at.is_some_and(|d| !t.life.iter().any(|l| l.0 > d && l.1 > 0.0));
    let dead = t.deaths.last().is_some_and(|d| d.1) || down || sampled.is_some_and(|l| l <= 0.0);
    let life = if dead { 0.0 } else { sampled.unwrap_or(max_life - dealt).max(0.0) };
    let pct = (max_life > 0.0).then(|| ((life / max_life * 100.0).min(100.0) * 10.0).round() / 10.0);
    Some(Boss { life, max_life, pct, dead })
}

/// Damage in a window centred on each point, as (seconds, sum) (dpsSeries.ts).
fn rolling(hits: &[Hit], origin: i64, stride: f64) -> Vec<(f64, f64)> {
    let mut sorted: Vec<(f64, f64)> = hits.iter().map(|h| ((h.at() - origin) as f64, h.damage)).collect();
    sorted.sort_by(|a, b| a.0.total_cmp(&b.0));
    let Some(&(max, _)) = sorted.last() else { return vec![] };
    let half = WINDOW_SEC / 2.0;
    let (mut lo, mut hi, mut sum, mut c) = (0, 0, 0.0, 0.0);
    let mut out = Vec::new();
    while c <= max {
        while hi < sorted.len() && sorted[hi].0 < c + half {
            sum += sorted[hi].1;
            hi += 1;
        }
        while lo < sorted.len() && sorted[lo].0 < c - half {
            sum -= sorted[lo].1;
            lo += 1;
        }
        out.push((c, sum));
        c += stride;
    }
    out
}

/// 1234567 as "1.23M" (util.ts humanReadableNumber).
pub fn short_number(n: f64) -> String {
    const SUFFIX: [&str; 3] = ["K", "M", "B"];
    if !n.is_finite() || n == 0.0 {
        return "0K".into();
    }
    let mut v = n.abs() / 1000.0;
    let mut i = 0;
    while i < SUFFIX.len() - 1 && (v * 100.0).round() / 100.0 >= 1000.0 {
        v /= 1000.0;
        i += 1;
    }
    format!("{}{v:.2}{}", if n < 0.0 { "-" } else { "" }, SUFFIX[i])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_round_before_the_unit_is_chosen() {
        assert_eq!(short_number(999_999.0), "1.00M");
        assert_eq!(short_number(1234.0), "1.23K");
        assert_eq!(short_number(0.0), "0K");
    }

    #[test]
    fn overlapping_spans_merge() {
        assert_eq!(merge(vec![(5, 8), (0, 5), (10, 11)]), [(0, 8), (10, 11)]);
    }
}
