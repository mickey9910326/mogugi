// Per-frame record (name, title switch, optional own look) stored as JSON in OverlayLayout.frame.
import { COMPONENT_NAMES, defaultLayoutOf, FIXED_FRAMES, layoutOf, MIN_WIDTH, sectionItems } from './overlayComponents';
import { frameOfKey, groupIdsOf, isGroupOf, type Layouts } from './overlayGroups';
import type { ComponentId, OverlayLayout } from './overlayProtocol';
import type { OverlaySettings } from './overlaySettings';
import {
    cleanTitleText, defaultCcSection, defaultCooldownSection, iconPx, itemKey, normalizeCcLook, normalizeCooldownLook, unitId,
    type CcLook, type CooldownLook, type SectionId,
} from './overlaySections';

export type SectionLook = CcLook | CooldownLook;
/** `titleOn` null follows the section's `title`; `look` null follows the section look. */
export interface FrameRec { n: number; name: string; titleOn: boolean | null; look: SectionLook | null }

export const frameField = (r: FrameRec): string => JSON.stringify(r);

/** '' in 雜項, where a frame goes by the name of its item. */
const defaultName = (sec: SectionId, n: number): string => (sec === 'misc' ? '' : `${COMPONENT_NAMES[sec]} ${n}`);

export function defaultFrameRec(sec: SectionId, kind: 'unit' | 'group', n: number): FrameRec {
    return { n, name: defaultName(sec, n), titleOn: kind === 'unit' ? false : null, look: null };
}

export const resetFrameRec = (sec: SectionId, kind: 'unit' | 'group', r: FrameRec): FrameRec =>
    defaultFrameRec(sec, kind, r.n);

export function parseFrame(sec: SectionId, raw: string | undefined): FrameRec | null {
    if (!raw) return null;
    let v: unknown;
    try { v = JSON.parse(raw); } catch { return null; }
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const r = v as Record<string, unknown>;
    if (typeof r.n !== 'number' || !Number.isInteger(r.n) || r.n <= 0) return null;
    let look: SectionLook | null = null;
    if (typeof r.look === 'object' && r.look !== null) {
        look = sec === 'cooldown'
            ? normalizeCooldownLook(r.look, defaultCooldownSection().look)
            : normalizeCcLook(r.look, defaultCcSection(sec).look);
    }
    return {
        n: r.n,
        name: (sec === 'misc' && r.name === `${COMPONENT_NAMES.misc} ${r.n}` ? '' : cleanTitleText(r.name)) || defaultName(sec, r.n),
        titleOn: typeof r.titleOn === 'boolean' ? r.titleOn : null,
        look,
    };
}

const SECTIONS: readonly SectionId[] = ['ccBoss', 'ccSelf', 'ccParty', 'cooldown', 'burst', 'misc'];

/** Side by side distance of new 雜項 frames, and the height one may take. */
const MISC_STEP = 128;
const MISC_ROW = 60;

/** A frame for every 雜項 item that has none, in a row from where the shared 雜項 frame was. */
export function miscLayouts(s: OverlaySettings, layouts: Layouts): Record<ComponentId, OverlayLayout> {
    const out: Record<ComponentId, OverlayLayout> = {};
    if (!layouts) return out;
    const ids = s.misc.items.map(it => unitId('misc', itemKey(it)));
    const taken = ids.flatMap(id => layouts[id] ?? []);
    const first = taken.length === 0;
    // Holds one icon with its text.
    const width = Math.max(MIN_WIDTH, iconPx(s.misc.look) + 12);
    for (const it of s.misc.items) {
        const id = unitId('misc', itemKey(it));
        if (layouts[id]) continue;
        const home = layouts[frameOfKey('misc', itemKey(it), layouts)];
        const preset = defaultLayoutOf(id);
        if (!home && preset.frame) { out[id] = { ...preset }; taken.push(out[id]); continue; }
        const { anchor, x: left, y } = home && !home.dock ? home : defaultLayoutOf('misc');
        const step = anchor === 'tr' || anchor === 'br' ? -MISC_STEP : MISC_STEP;
        let x = left;
        while (taken.some(t => t.anchor === anchor && Math.abs(t.x - x) < MISC_STEP && Math.abs(t.y - y) < MISC_ROW)) x += step;
        out[id] = { enabled: !first || (home?.enabled ?? true), anchor, x, y, width, maxRows: 1 };
        taken.push(out[id]);
    }
    for (const [id, lay] of Object.entries(layouts)) {
        if (lay && (lay.dock === 'misc' || isGroupOf('misc', lay.dock ?? ''))) out[id] = { ...lay, dock: ids[0] ?? '' };
    }
    return out;
}

/** Fresh records for every unit/group layout that has none; numbers are handed out per section. */
export function missingFrameRecords(s: OverlaySettings, stored: Layouts): Record<ComponentId, OverlayLayout> {
    const out = miscLayouts(s, stored);
    const layouts = { ...stored, ...out };
    for (const sec of SECTIONS) {
        const groups = (sec === 'misc' ? [] : groupIdsOf(sec, layouts)).map(id => ({ id, kind: 'group' as const }));
        const units = sectionItems(s, sec).map(it => unitId(sec, itemKey(it)))
            .filter(id => layouts?.[id] && !isGroupOf(sec, id)).map(id => ({ id, kind: 'unit' as const }));
        const used = new Set<number>();
        const todo: { id: ComponentId; kind: 'unit' | 'group' }[] = [];
        for (const e of [...groups, ...units]) {
            const rec = parseFrame(sec, layouts?.[e.id]?.frame);
            if (rec) used.add(rec.n); else todo.push(e);
        }
        let n = 1;
        for (const e of todo) {
            while (used.has(n)) n++;
            used.add(n);
            const lay = layouts?.[e.id];
            if (lay) out[e.id] = { ...lay, frame: frameField(defaultFrameRec(sec, e.kind, n)) };
        }
    }
    return out;
}

/** The frames every player has that are not stored yet, as they show now. */
export const missingDefaults = (stored: NonNullable<Layouts>): Record<ComponentId, OverlayLayout> =>
    Object.fromEntries(FIXED_FRAMES.filter(id => !stored[id]).map(id => [id, { ...layoutOf(id, stored) }]));

export const sectionTitle = (s: OverlaySettings, sec: SectionId): string =>
    (sec === 'cooldown' ? s.cooldown.look : s[sec].look).titleText || COMPONENT_NAMES[sec];

export function memberClassOf(sec: SectionId, key: string): string {
    if (sec === 'cooldown') return key;
    if (key === '192') return '680';
    if (key === '1121' || key === '1150') return '63';
    return key;
}
