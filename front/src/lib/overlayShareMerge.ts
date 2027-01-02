// Decides what an imported share changes: new settings plus layout saves/removes.
import { miscLayouts } from './overlayFrames';
import { layoutOf, MIN_WIDTH, SECTION_ORDER } from './overlayComponents';
import type { Anchor, OverlayLayout } from './overlayProtocol';
import { BALL_ITEM, itemKey, SAFE_ROOM_ITEM, unitId, withReadySounds, withSounds, type CcSection } from './overlaySections';
import type { OverlaySettings } from './overlaySettings';
import type { SharePayload } from './overlayShareCodec';

export type RegionId = 'general' | 'dps' | 'ccBoss' | 'ccSelf' | 'ccParty' | 'cooldown' | 'misc' | 'burst' | 'alerts';

// Same labels and order as the pages of the overlay settings tab.
export const REGIONS: readonly { id: RegionId; label: string; hasPosition: boolean }[] = [
    { id: 'general', label: '通用', hasPosition: false },
    { id: 'dps', label: '簡易戰鬥資訊', hasPosition: true },
    { id: 'ccBoss', label: 'BOSS CC', hasPosition: true },
    { id: 'ccSelf', label: '自身 CC', hasPosition: true },
    { id: 'ccParty', label: '隊伍 CC', hasPosition: true },
    { id: 'cooldown', label: '技能冷卻', hasPosition: true },
    { id: 'misc', label: '雜項', hasPosition: true },
    { id: 'burst', label: '爆發提示', hasPosition: true },
    { id: 'alerts', label: '提醒', hasPosition: true },
];

export type Layouts = Partial<Record<string, OverlayLayout>>;
export interface RegionPick { import: boolean; position: boolean }
export interface LayoutOps { saves: Record<string, OverlayLayout>; removes: string[] }
export interface MergeResult extends LayoutOps { settings: OverlaySettings }

/** Frames the 雜項 region carries beside those of its items; 'field' is the older frame of both. */
const MECHANIC_IDS: readonly string[] = ['rocks', 'orbs', 'field'];
/** 雜項 items older versions did not have, and their frames. */
const NEW_ITEMS: readonly number[] = [SAFE_ROOM_ITEM, BALL_ITEM];
const NEW_UNITS: readonly string[] = NEW_ITEMS.map(id => unitId('misc', `${id}`));
const ID_RE = /^[A-Za-z0-9_-]+$/;
const ANCHORS: readonly string[] = ['tl', 'tr', 'bl', 'br', 'center'];
const FIXED_IDS = ['dps', 'alerts', ...MECHANIC_IDS, ...SECTION_ORDER];
const MAX_ORDER = 64;
/** Go's maxOverlayFrame; the limit is in UTF-8 bytes. */
export const MAX_FRAME_LEN = 2048;
const BLOCKED_IDS = ['__proto__', 'constructor', 'prototype'];

const isPlain = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
const inRange = (v: unknown, lo: number, hi: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

export function regionOfLayoutId(id: string): RegionId | null {
    if (id === 'dps' || id === 'alerts') return id;
    if (MECHANIC_IDS.includes(id)) return 'misc';
    for (const sec of SECTION_ORDER) {
        if (id === sec) return sec;
        if (id.startsWith(sec + '-') && ID_RE.test(id.slice(sec.length + 1))) return sec;
    }
    return null;
}

/** Keeps only layouts Go's ValidOverlayLayout accepts; repairs order and dock instead of dropping. */
export function sanitizeLayouts(raw: Record<string, unknown>): Layouts {
    const out: Layouts = {};
    for (const [id, v] of Object.entries(raw)) {
        if (!validId(id) || BLOCKED_IDS.includes(id) || !isPlain(v)) continue;
        if (typeof v.enabled !== 'boolean' || typeof v.anchor !== 'string' || !ANCHORS.includes(v.anchor)) continue;
        if (!inRange(v.x, -1e6, 1e6) || !inRange(v.y, -1e6, 1e6)) continue;
        if (!inRange(v.width, MIN_WIDTH, 800) || !inRange(v.maxRows, 1, 20)) continue;
        const l: OverlayLayout = { enabled: v.enabled, anchor: v.anchor as Anchor, x: v.x, y: v.y, width: v.width, maxRows: v.maxRows };
        if ('dock' in v) l.dock = validId(v.dock) ? v.dock : '';
        if (Array.isArray(v.order)) l.order = v.order.filter(validId).slice(0, MAX_ORDER);
        if (typeof v.frame === 'string' && new TextEncoder().encode(v.frame).length <= MAX_FRAME_LEN) l.frame = v.frame;
        out[id] = l;
    }
    return out;
}

export function regionSummary(p: SharePayload, r: RegionId): string {
    const s = p.settings;
    switch (r) {
        case 'general': return '背景、狀態顏色、整體縮放';
        case 'dps': return '';
        case 'cooldown': return `${s.cooldown.items.length} 個技能`;
        case 'alerts': return `${s.rules.length} 條進階提醒、提醒框外觀、語音`;
        case 'misc': return `${s.misc.items.length} 個圖示、機制方位、安全屋語音`;
        default: return `${s[r].items.length} 個圖示`;
    }
}

/** Compares layouts treating a missing dock/order/frame as empty. */
const canon = (l: OverlayLayout) => JSON.stringify([l.enabled, l.anchor, l.x, l.y, l.width, l.maxRows, l.dock ?? '', l.order ?? [], l.frame ?? '']);
const sameLayout = (a: OverlayLayout | undefined, b: OverlayLayout | undefined) =>
    !!a && !!b && canon(a) === canon(b);

function applySettings(next: OverlaySettings, own: OverlaySettings, from: OverlaySettings, r: RegionId, hasMechanics: boolean) {
    const c = <T>(v: T): T => structuredClone(v);
    // Sound files stay each player's own.
    const mine = (sec: CcSection, old: CcSection) => withSounds(c(sec), (it, k) => old.items.find(o => o.id === it.id)?.notices?.[k]?.sound ?? '');
    switch (r) {
        case 'general':
            next.general = c(from.general);
            // Costs CPU, so it stays each player's own choice.
            if (own.general.tenths) next.general.tenths = true;
            else delete next.general.tenths;
            next.scale = from.scale;
            break;
        case 'dps': next.dpsLook = c(from.dpsLook); break;
        case 'alerts':
            next.alerts = c(from.alerts);
            // Sound files stay each player's own.
            next.rules = from.rules.map(x => ({ ...c(x), sound: own.rules.find(o => o.id === x.id)?.sound ?? '' }));
            next.voice = { ...c(from.voice), voiceName: own.voice.voiceName, ai: c(own.voice.ai), own: c(own.voice.own) };
            break;
        case 'cooldown':
            next.cooldown = withReadySounds(c(from.cooldown), id => own.cooldown.items.find(o => o.skillId === id)?.ready?.sound ?? '');
            break;
        case 'misc':
            next.misc = mine(from.misc, own.misc);
            if (!hasMechanics) {
                const kept = (id: number) => NEW_ITEMS.includes(id) && own.misc.items.find(o => o.id === id);
                next.misc.items = next.misc.items.map(it => c(kept(it.id) || it));
            } else {
                next.mechanics = c(from.mechanics);
                for (const k of ['safeRoom', 'faith'] as const) next.mechanics[k].sound = own.mechanics[k].sound;
            }
            break;
        default: next[r] = mine(from[r], own[r]);
    }
}

function repairDocks(layouts: Layouts) {
    const existing = new Set([...FIXED_IDS, ...Object.keys(layouts)]);
    const undock = (id: string) => {
        layouts[id] = { ...layouts[id]!, dock: '', anchor: 'center', x: 0, y: 0 };
    };
    for (const id of Object.keys(layouts)) {
        const d = layouts[id]!.dock;
        if (d && !existing.has(d)) undock(id);
    }
    for (;;) {
        const cycle = findCycle(layouts);
        if (!cycle) return;
        undock(cycle.sort()[0]);
    }
}

function findCycle(layouts: Layouts): string[] | null {
    for (const start of Object.keys(layouts).sort()) {
        const path: string[] = [];
        let cur: string | undefined = start;
        while (cur && layouts[cur]) {
            const at = path.indexOf(cur);
            if (at >= 0) return path.slice(at);
            path.push(cur);
            cur = layouts[cur]!.dock || undefined;
        }
    }
    return null;
}

/** 雜項 is one frame for each item and the two boss mechanics; an older sender has nothing to say of the newer ones. */
function mergeMisc(target: Layouts, own: OverlaySettings, ownLayouts: Layouts, p: SharePayload, sent: Layouts, position: boolean) {
    const old = p.mechanics === false;
    const unsaid = (id: string) => old && (MECHANIC_IDS.includes(id) || NEW_UNITS.includes(id));
    const theirs: Layouts = { ...sent, ...miscLayouts(p.settings, sent) };
    const mine: Layouts = { ...ownLayouts, ...miscLayouts(own, ownLayouts) };
    const units = p.settings.misc.items.map(it => unitId('misc', itemKey(it)));
    if (position) {
        for (const id of Object.keys(target)) if (regionOfLayoutId(id) === 'misc' && !unsaid(id)) delete target[id];
        for (const [id, l] of Object.entries(old ? theirs : sent)) if (l && regionOfLayoutId(id) === 'misc' && !unsaid(id)) target[id] = l;
        // A frame of one's own that had no record yet would move with the row it is laid out in.
        if (old) for (const id of NEW_UNITS) if (mine[id]) target[id] = mine[id];
        return;
    }
    for (const id of units) {
        const from = theirs[id];
        const to = mine[id] ?? from;
        if (!from || !to || unsaid(id)) continue;
        const next = { ...to, enabled: from.enabled, frame: from.frame };
        if (!next.frame) delete next.frame;
        target[id] = next;
    }
    for (const id of old ? [] : ['rocks', 'orbs']) {
        const l = layoutOf(id, ownLayouts);
        const { enabled } = layoutOf(id, sent);
        if (enabled !== l.enabled) target[id] = { ...l, enabled };
    }
}

/** `keep`: where the parts come from that are never taken from the payload. */
export function mergeImport(
    own: OverlaySettings, ownLayouts: Layouts, p: SharePayload, picks: Partial<Record<RegionId, RegionPick>>, keep: OverlaySettings = own,
): MergeResult {
    const sent = sanitizeLayouts(p.layouts);
    const settings = structuredClone(own);
    const target: Layouts = {};
    for (const [id, l] of Object.entries(ownLayouts)) if (l) target[id] = l;

    for (const r of REGIONS) {
        const pick = picks[r.id];
        if (!pick?.import) continue;
        applySettings(settings, keep, p.settings, r.id, p.mechanics !== false);
        if (r.id === 'general') continue;
        if (r.id === 'misc') {
            mergeMisc(target, own, ownLayouts, p, sent, pick.position);
            continue;
        }
        const theirs = layoutOf(r.id, sent);
        if (pick.position) {
            for (const id of Object.keys(target)) {
                if (regionOfLayoutId(id) === r.id || (r.id === 'ccBoss' && id === 'cc')) delete target[id];
            }
            for (const [id, l] of Object.entries(sent)) if (l && regionOfLayoutId(id) === r.id) target[id] = l;
            // An unstored sender frame stays unstored (same effective default), unless a legacy cc supplies it.
            if (sent[r.id] || (r.id === 'ccBoss' && sent.cc)) target[r.id] = theirs;
        } else {
            const main: OverlayLayout = { ...layoutOf(r.id, ownLayouts), enabled: theirs.enabled };
            delete main.order;
            if (theirs.order) main.order = theirs.order;
            target[r.id] = main;
        }
    }
    repairDocks(target);

    const ops = diffLayouts(ownLayouts, target);
    return { settings, ...ops };
}

/** Ops that turn `from` into `to`. */
function diffLayouts(from: Layouts, to: Layouts): LayoutOps {
    const saves: Record<string, OverlayLayout> = {};
    const removes: string[] = [];
    for (const id of Object.keys(from)) if (from[id] && !to[id]) removes.push(id);
    for (const [id, l] of Object.entries(to)) if (l && !sameLayout(from[id], l)) saves[id] = l;
    return { saves, removes };
}

export const undoOps = (before: Layouts, after: Layouts): LayoutOps => diffLayouts(after, before);

export function applyOps(layouts: Layouts, ops: LayoutOps): Layouts {
    const out: Layouts = { ...layouts };
    for (const id of ops.removes) delete out[id];
    for (const [id, l] of Object.entries(ops.saves)) out[id] = l;
    return out;
}
