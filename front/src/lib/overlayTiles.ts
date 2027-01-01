import type { EntityActor } from '@/eventActor';
import type { Casting } from './castLive';
import { activeCondition, formatRemaining, outlasts, TENTHS_BELOW_SEC } from './overlayModel';
import { BALL_ITEM, FAITH_ITEM, itemKey, SAFE_ROOM_ITEM, toneOf, WARCRY_PLAY_ITEM, type ToneKey, type CcItem, type CcSection, type CooldownItem, type CooldownSection, type IconRef } from './overlaySections';
import type { CooldownRowVM } from './skillCooldown';
import { clockText, gaugePct, secondsToFull, TUAIRIM_CC, type Gauge } from './tuairim';

export type TileState = 'ok' | 'warn' | 'safe' | 'gone' | 'cooling' | 'ready' | 'casting';
export interface TileVM {
    key: string; holderId: string; label: string; icon: IconRef;
    /** Parts of `label` kept apart; `fixedLabel` marks a label (the 信念值 clock) that never changes. */
    itemLabel: string; holderName: string; fixedLabel: boolean;
    /** Seconds text ('' none, 'OK' for a ready cooldown). */
    sec: string;
    state: TileState; hl: boolean; faint: boolean;
    /** Cooldown left as a 0..1 fraction for the sweep mask; 0 = none. */
    mask: number;
    isSelf: boolean;
    /** The label is shown whole, also past the edges of the icon. */
    wide?: true;
    /** Opacity in percent when faint; absent follows the look. */
    dim?: number;
    /** Colour of its state, lit at all times; absent follows the highlight options. */
    tone?: string;
}
export interface Holder { id: string; name: string; isSelf: boolean }

// Same sentinel as eventActor: a DisableAt this far out means "never expires".
const NO_EXPIRY_SEC = 1e12;
// 崩壞的波動 as a CC on the boss.
const WAVE_CC = 803;

const arcanaHidden = (arcana: number[], own: number | null): boolean =>
    arcana.length > 0 && (own === null || !arcana.includes(own));

/** The estimated time to fire on the icon, the percent underneath. */
const gaugeView = (g: Gauge) => ({
    label: `${gaugePct(g)}%`, sec: clockText(secondsToFull(g)), fixedLabel: true,
    state: 'cooling' as const, hl: false, faint: false, mask: 1 - g.value / g.max,
});

export function buildCcTiles(sec: CcSection, i: {
    holders: Holder[]; actors: Record<string, EntityActor>; now: number; ownArcana: number | null; judgeGone: boolean;
    arcanaOf: (id: string) => number | null;
    /** A holder's 信念值, or null when unknown (only the local character's is sent). */
    gauge?: (id: string) => Gauge | null;
    tenths?: boolean;
    /** Items read from someone other than `holders`; undefined keeps them. */
    holdersOf?: (item: CcItem) => Holder[] | undefined;
}): Map<string, TileVM[]> {
    const out = new Map<string, TileVM[]>();
    for (const item of sec.items) {
        if (!item.enabled || arcanaHidden(item.arcana, i.ownArcana)) continue;
        const key = itemKey(item);
        const tiles: TileVM[] = [];
        for (const h of i.holdersOf?.(item) ?? i.holders) {
            if (arcanaHidden(item.mateArcana, i.arcanaOf(h.id))) continue;
            const conds = i.actors[h.id]?.conditionMap ?? {};
            let matched = 0;
            let cond;
            for (const id of item.ids) {
                cond = activeCondition(conds, id, i.now);
                if (cond) { matched = id; break; }
            }
            const label = sec.look.names === 'label' ? item.label : sec.look.names === 'member' ? h.name : '';
            const tile = {
                key, holderId: h.id, label, mask: 0, isSelf: h.isSelf,
                itemLabel: item.label, holderName: h.name, fixedLabel: false,
            };
            const g = !cond && item.ids.includes(TUAIRIM_CC) ? i.gauge?.(h.id) ?? null : null;
            if (g) {
                tiles.push({ ...tile, icon: item.icon, ...gaugeView(g) });
                continue;
            }
            if (!cond) {
                if (!(i.judgeGone && item.goneHl)) continue;
                tiles.push({ ...tile, icon: item.icon, sec: '', state: 'gone', hl: true, faint: false });
                continue;
            }
            const icon: IconRef = item.ids.length > 1 ? { kind: 'cc', id: matched } : item.icon;
            const left = cond.DisableAt === 0 || cond.DisableAt >= NO_EXPIRY_SEC ? null : cond.DisableAt - i.now;
            const secText = left === null ? '' : formatRemaining(left, i.tenths);
            if (left === null || left > item.warnSec) {
                tiles.push({ ...tile, icon, sec: secText, state: 'ok', hl: false, faint: true });
                continue;
            }
            const safe = item.renew > 0 && outlasts(conds, item.renew, cond.DisableAt, i.now);
            tiles.push({ ...tile, icon, sec: secText, state: safe ? 'safe' : 'warn', hl: item.warnHl, faint: false });
        }
        out.set(key, tiles);
    }
    return out;
}

/** 演奏中 has a tile per performer, beside the running 戰吼; 崩壞 shows its cast in its own tile until it is active. */
export function addCastingTiles(map: Map<string, TileVM[]>, items: CcItem[], casting: Casting, holderOf: (id: string) => Holder, ownerId: string): void {
    for (const item of items) {
        const key = itemKey(item);
        // Absent = the item is off or hidden.
        if (map.get(key)?.length !== 0) continue;
        const tile = (h: Holder, label: string, sec: string, state: TileState = 'casting'): TileVM => ({
            key, holderId: h.id, holderName: h.name, isSelf: h.isSelf, label, itemLabel: label, fixedLabel: true,
            icon: item.icon, sec, state, hl: false, faint: false, mask: 0,
        });
        if (item.id === WARCRY_PLAY_ITEM) {
            map.set(key, casting.songs.map(s => { const h = holderOf(s.id); return tile(h, h.name, String(s.sec), s.on ? 'ok' : 'casting'); }));
        } else if (casting.wave && item.ids.includes(WAVE_CC)) map.set(key, [tile(holderOf(ownerId), '施放中', '')]);
    }
}

/** Colours every tile of 爆發提示 by its state; an item without an effect gets a tile for that when `owner` is given. */
export function addBurstTones(map: Map<string, TileVM[]>, items: CcItem[], owner: Holder | null): void {
    for (const item of items) {
        const key = itemKey(item);
        const tiles = map.get(key);
        if (!tiles) continue;
        const styled = (k: ToneKey) => ({ faint: true, tone: toneOf(item, k), ...(item.dims?.[k] !== undefined ? { dim: item.dims[k] } : {}) });
        if (tiles.length) {
            map.set(key, tiles.map(t => ({ ...t, ...styled(t.state === 'casting' ? 'cast' : 'on') })));
        } else if (owner && !item.noneOff) {
            map.set(key, [{
                key, holderId: owner.id, holderName: owner.name, isSelf: owner.isSelf, label: item.label, itemLabel: item.label, fixedLabel: false,
                icon: item.icon, sec: '', state: 'gone', hl: true, mask: 0, ...styled('none'),
            }]);
        }
    }
}

/** What the mechanic items of 雜項 show; `left` is in seconds. */
export interface Mechanics {
    /** `target`: the player it comes to, while that is known. */
    safeRoom: { bossId: string; left: number; target?: Holder } | null;
    /** `active`: it has fired and its effect still runs. */
    faith: { holder: Holder; gauge: Gauge | null; active: boolean } | null;
    balls: { id: string; left: number; /** Still to take, of `total`. */ hits: number; total: number }[];
}
export const NO_MECHANICS: Mechanics = { safeRoom: null, faith: null, balls: [] };

/** 信念 shows the time until it fires, never what is left of its effect. 安全屋 counts down through the whole fight; 籠罩之神的奇蹟 shows its time on the icon and the hits left below. */
export function addMechanicTiles(map: Map<string, TileVM[]>, items: CcItem[], m: Mechanics, nameOf: (id: string) => string, tenths = false, selfTone = ''): void {
    for (const item of items) {
        const key = itemKey(item);
        // Absent = the item is off or hidden.
        if (!map.has(key)) continue;
        const base = { key, icon: item.icon, itemLabel: item.label, isSelf: false, faint: false };
        if (item.id === FAITH_ITEM) {
            if (!m.faith) { map.set(key, []); continue; }
            const { holder, gauge, active } = m.faith;
            const tile = { ...base, holderId: holder.id, holderName: holder.name, isSelf: holder.isSelf };
            if (active) map.set(key, [{ ...tile, label: '觸發中', fixedLabel: true, sec: '', state: 'ready', hl: true, mask: 0 }]);
            else map.set(key, gauge ? [{ ...tile, ...gaugeView(gauge) }] : []);
        } else if (item.id === SAFE_ROOM_ITEM && m.safeRoom) {
            const { bossId, left, target } = m.safeRoom;
            if (target) {
                map.set(key, [{
                    ...base, holderId: target.id, holderName: target.name, isSelf: target.isSelf, label: target.name, fixedLabel: true, wide: true,
                    sec: cooldownText(left, tenths), state: 'warn', hl: true, mask: 0, ...(target.isSelf && selfTone ? { tone: selfTone } : {}),
                }]);
                continue;
            }
            const warn = left <= item.warnSec;
            map.set(key, [{
                ...base, holderId: bossId, holderName: nameOf(bossId), label: item.label, fixedLabel: false,
                sec: cooldownText(left, tenths), state: warn ? 'warn' : 'ok', hl: warn && item.warnHl, mask: 0,
            }]);
        } else if (item.id === BALL_ITEM) {
            map.set(key, m.balls.map(b => ({
                ...base, holderId: b.id, holderName: nameOf(b.id), label: `${b.hits}/${b.total}`, fixedLabel: true,
                sec: cooldownText(b.left, tenths), state: 'cooling', hl: false, mask: 1 - b.hits / b.total,
            })));
        }
    }
}

/** Rounded up, so a cooldown never reads 0 while it is still running. */
function cooldownText(left: number, tenths = false): string {
    const t = Math.ceil(left * 10) / 10;
    return tenths && t < TENTHS_BELOW_SEC ? t.toFixed(1) : String(Math.ceil(left));
}

/** Whether an item shows the cooldown of a player. */
export function cooldownShown(item: CooldownItem, r: CooldownRowVM, i: { ownerId: string; partyIds: string[]; ownArcana: number | null }): boolean {
    if (!item.enabled || arcanaHidden(item.arcana, i.ownArcana)) return false;
    const self = !!r.isSelf || r.id === i.ownerId;
    return item.who === 'all' || self || (item.who === 'party' && i.partyIds.includes(r.id));
}

export function buildCooldownTiles(sec: CooldownSection, rows: CooldownRowVM[], i: {
    ownerId: string; partyIds: string[]; ownArcana: number | null; tenths?: boolean;
}): Map<string, TileVM[]> {
    const out = new Map<string, TileVM[]>();
    const rank = (r: CooldownRowVM): number => {
        const n = i.partyIds.indexOf(r.id);
        return n < 0 ? i.partyIds.length : n;
    };
    const isSelf = (r: CooldownRowVM): boolean => !!r.isSelf || r.id === i.ownerId;
    for (const item of sec.items) {
        if (!item.enabled || arcanaHidden(item.arcana, i.ownArcana)) continue;
        const key = itemKey(item);
        const picked = rows.filter(r => r.skills.some(s => s.skillId === item.skillId) && cooldownShown(item, r, i)).sort((a, b) =>
            Number(isSelf(b)) - Number(isSelf(a)) || rank(a) - rank(b) || a.name.localeCompare(b.name));
        out.set(key, picked.map(r => {
            const s = r.skills.find(x => x.skillId === item.skillId)!;
            const base = {
                key, holderId: r.id, label: sec.look.names ? r.name : '',
                itemLabel: '', holderName: r.name, fixedLabel: false,
                icon: { kind: 'skill', id: item.skillId } as IconRef, isSelf: isSelf(r), faint: false,
            };
            if (s.remaining > 0) {
                return { ...base, sec: cooldownText(s.remaining, i.tenths), state: 'cooling' as const, hl: false,
                    mask: s.total > 0 ? Math.min(1, s.remaining / s.total) : 0 };
            }
            return { ...base, sec: 'OK', state: 'ready' as const, hl: true, mask: 0 };
        }));
    }
    return out;
}
