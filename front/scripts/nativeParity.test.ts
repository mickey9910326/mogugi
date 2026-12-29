// Expected numbers for native/tests/parity.rs, computed by the modules the battle tab uses.
// UPDATE_PARITY=1 rewrites them; MOGUGI_PARITY_LOG adds a local recording.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DamageCollectorManager } from '../src/actionCollector';
import { ActorManager, type EntityActor, type EntityDamage } from '../src/eventActor';
import { activeDps, activeSeconds, deathSpans, excludedSpans, invincibleOf } from '../src/lib/activeDps';
import { buildPlayerRows, dpsOf, shareOf } from '../src/lib/battleStats';
import { bossInfoOf } from '../src/lib/bossInfo';
import { DEFAULT_BOSS_RACE_IDS } from '../src/lib/bossRaces';
import { rollingDamageSeries } from '../src/lib/dpsSeries';
import { buildDpsEntities, fightOwner, fightSpan } from '../src/lib/effectTimeline';
import { dispatchEvents, type EventSink } from '../src/lib/eventDispatch';
import { fightStats } from '../src/lib/overlayModel';
import { partyDuring } from '../src/lib/partyRoster';
import { buildSkillRows } from '../src/lib/skillRows';
import { buildTargetList, titleBoss } from '../src/lib/targets';
import { computeGroupedStats } from '../src/lib/timeRangeFilter';
import type { eventBase } from '../src/protocols';

const isBoss = (race: number) => DEFAULT_BOSS_RACE_IDS.includes(race);
const MAX_MOBS = 40;

function golden(text: string) {
    const dc = new DamageCollectorManager();
    const am = new ActorManager(dc);
    const sink = new Proxy({}, {
        get: (_t, k) => k === 'battle' ? (e: eventBase) => am.onEvent(e)
            : k === 'historyEvicted' ? (at: number, present?: string[]) => { am.evictBefore(at, present); dc.evictBefore(at); }
                : () => { /* not battle data */ },
    }) as EventSink;
    for (const line of text.split('\n')) if (line.trim()) dispatchEvents([JSON.parse(line)], sink);

    const actors = Object.values(am.entityMap);
    const byTarget = computeGroupedStats(dc.damages, d => d.TargetId);
    const targets = buildTargetList({
        totals: byTarget.groupedTotalDamages, total: byTarget.totalDamage, hiddenIds: new Set(), hiddenRaces: new Set(),
        bossOnly: false, raceOf: id => am.entityMap[id]?.raceId ?? -1, isBoss, isAlly: ActorManager.isAllyId,
    });
    const byAttacker: Record<string, EntityDamage[]> = {};
    for (const d of dc.damages) (byAttacker[d.Id] ??= []).push(d);

    // The same steps as BattleTab.vue.
    const fightMembers = (entities: { damages: { At: number }[] }[]) => {
        const span = fightSpan(entities);
        const party = partyDuring(am.partyHistory, span?.start ?? -Infinity, span?.end ?? Infinity);
        if (!party) return null;
        const self = span ? fightOwner(am.ownerHistory, span.start) || am.ownerEntityId : am.ownerEntityId;
        if (self) party.add(self);
        return party;
    };
    const fight = (tid: string) => {
        const grouped: Record<string, EntityDamage[]> = {};
        for (const a of actors) if (a.isPC) grouped[a.id] = byAttacker[a.id] ?? [];
        let entities = buildDpsEntities({
            grouped, actorOf: id => am.entityMap[id], nameOf: (_a, id) => id, targetId: tid, minAt: null, maxAt: null,
        });
        const inChart = fightMembers(entities);
        if (inChart) entities = entities.filter(e => inChart.has(e.id ?? ''));
        const members = fightMembers(entities);
        const rows = buildPlayerRows({
            actors: actors.filter(a => a.isPC && (!members || members.has(a.id))),
            keepZero: members ? id => members.has(id) : undefined,
            byAttacker: id => byAttacker[id] ?? [], targetId: tid, minAt: null, maxAt: null,
        });
        const all = rows.reduce((s, r) => s + r.totalDamage, 0);
        const span = fightSpan(entities);
        const target: EntityActor | null = am.entityMap[tid] ?? null;
        const invincible = span ? invincibleOf(target?.conditionHistory, span.end) : [];
        const stats = fightStats(rows);
        const boss = bossInfoOf({
            target, isBoss, name: '', dealt: targets.find(([id]) => id === tid)?.[1] ?? 0, at: null, stats,
        });
        return {
            id: tid,
            partyDps: stats.partyDps,
            boss: boss && { life: boss.life, hpPct: boss.hpPct, dead: boss.dead },
            players: rows.map(r => {
                const d = r.damages;
                const excluded = span ? excludedSpans(span.start, [...invincible, ...deathSpans(r.actor.deathHistory, span.end)]) : [];
                const windows: [number, number][] = d.length >= 2 ? [[d[0].At, d[d.length - 1].At]] : [];
                const activeSec = activeSeconds(windows, excluded) || null;
                return {
                    id: r.actor.id, total: r.totalDamage, dps: dpsOf(r.totalDamage, d), share: shareOf(r.totalDamage, all),
                    activeSec, activeDps: activeDps(d, windows, excluded),
                    skills: buildSkillRows({
                        damages: d, skillUses: [], showPet: false, minAt: null, maxAt: null, skillName: String,
                        playerSpanSec: 0, activeSec, excluded, totalDamage: r.totalDamage,
                    }).map(s => ({
                        id: s.skillId, damage: s.damage, count: s.count, crits: Number(s.cells.critCount),
                        dps: s.dps, activeDps: s.activeDps, share: s.share,
                    })),
                };
            }),
            series: span ? [
                { id: '', points: rollingDamageSeries(entities.flatMap(e => e.damages), span.start, 15) },
                ...entities.map(e => ({ id: e.id, points: rollingDamageSeries(e.damages, span.start, 15) })),
            ] : [],
        };
    };
    const bosses = targets.filter(([id]) => id && isBoss(am.entityMap[id]?.raceId ?? -1));
    const mobs = targets.filter(t => t[0] && !bosses.includes(t)).slice(0, MAX_MOBS);
    return {
        targets: targets.map(([id, total]) => ({ id, total })),
        latestBoss: { id: titleBoss({ selected: null, actors: am.entityMap, isBoss })?.id ?? '' },
        fights: ['', ...bosses.map(t => t[0]), ...mobs.map(t => t[0])].map(fight),
    };
}

describe('numbers the native UI must match', () => {
    const dir = resolve(__dirname, '../../native/tests/fixtures');
    it('small log', () => {
        const file = resolve(dir, 'small.golden.json');
        const got = golden(readFileSync(resolve(dir, 'small.ndjson'), 'utf8'));
        if (process.env.UPDATE_PARITY) writeFileSync(file, JSON.stringify(got, null, 1) + '\n');
        expect(JSON.parse(JSON.stringify(got))).toEqual(JSON.parse(readFileSync(file, 'utf8')));
    });

    const log = process.env.MOGUGI_PARITY_LOG ?? '';
    it.skipIf(!existsSync(log))('a local recording', { timeout: 60_000 }, () => {
        const got = golden(readFileSync(log, 'utf8'));
        writeFileSync(log.replace(/\.ndjson$/, '.golden.json'), JSON.stringify(got));
        expect(got.targets.length).toBeGreaterThan(1);
    });
});
