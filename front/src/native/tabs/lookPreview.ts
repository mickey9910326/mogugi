// The example beside the appearance settings: drawn by the same code as the overlay, with made-up data.
import { buildMemberGrid } from '@/lib/memberGrid';
import { memberClassOf, type SectionLook } from '@/lib/overlayFrames';
import type { Rect } from '@/lib/overlayLayout';
import { alertPx, type OverlaySettings } from '@/lib/overlaySettings';
import {
    BALL_ITEM, DEFAULT_PAD, FAITH_ITEM, dpsFontPx, iconPx, itemKey, SAFE_ROOM_ITEM, textPx, dimOf, toneKeysOf, toneName, toneOf, WARCRY_PLAY_ITEM,
    type CcItem, type CcLook, type ToneKey, type CcSection, type CooldownSection, type PanelBg, type SectionId,
} from '@/lib/overlaySections';
import { addMechanicTiles, NO_MECHANICS, type Mechanics, type TileVM } from '@/lib/overlayTiles';
import type { AlertItem } from '@/overlay/useOverlayData';
import { sampleDps, sampleField, sampleMemberTiles, sampleTiles } from '@/overlay/sampleData';
import { labelOf, rgba, sectionOf } from '@/overlay/sectionView';
import { add, alertsBox, C, dpsBox, emptyLayer, fieldBox, gridBox, orbsBox, text, textWidth, tilesBox, type Box, type Layer } from '../overlayDraw';

/** The box beside the settings of one frame, with room for its heading. */
const SMALL = { width: 290, top: 30 };
/** The block at the head of a page, which has its heading outside. */
const WIDE = { width: 440, top: 12 };
const EDGE = 12, GAP = 12, CAPTION = 11;
const MIN_HEIGHT = 110;
const MAX_ITEMS = 8;

export interface Preview { w: number; h: number; layer: Layer }
interface Part { box: Box; caption?: string }

const bgCss = (s: OverlaySettings, bg: PanelBg | null) => { const b = bg ?? s.general.bg; return rgba(b.color, b.alpha); };

/** Puts the boxes side by side at the overlay's scale; one too wide for the preview is shrunk to fit. */
function compose(parts: Part[], scale: number, { width, top } = SMALL): Preview {
    const layer = emptyLayer();
    const room = width - 2 * EDGE;
    let x = EDGE, y = top, line = 0;
    for (const { box, caption } of parts) {
        const ink: Rect = box.ink;
        if (ink.w <= 0) continue;
        const k = Math.min(scale, room / ink.w);
        const cw = caption ? Math.ceil(textWidth(caption, CAPTION)) + 1 : 0;
        const w = Math.max(ink.w * k, cw), h = ink.h * k + (caption ? CAPTION * 1.5 : 0);
        if (x > EDGE && x + w > width - EDGE) { x = EDGE; y += line + GAP; line = 0; }
        add(layer, box.layer, (x + (w - ink.w * k) / 2) / k - ink.l, y / k - ink.t, k);
        if (caption) text(layer, x, y + ink.h * k, CAPTION * 1.5, caption, CAPTION, { w, center: true, color: C.white, alpha: 0.75 });
        x += w + GAP;
        line = Math.max(line, h);
    }
    return { w: width, h: Math.max(top === SMALL.top ? MIN_HEIGHT : 0, Math.ceil(y + line + EDGE)), layer };
}

/** The n-th example of a list shows the n-th state, so all of them can be seen. */
function varied(t: TileVM, item: CcItem | undefined, n: number): TileVM {
    if (!item) return n % 2 ? { ...t, sec: 'OK', state: 'ready', hl: true, mask: 0 } : t;
    if (n % 3 === 1) return { ...t, sec: String(item.warnSec), state: 'warn', hl: item.warnHl, faint: false };
    if (n % 3 === 2 && item.goneHl) return { ...t, sec: '', state: 'gone', hl: true, faint: false };
    return { ...t, sec: String(item.warnSec + 15) };
}

const BURST_STATES: Record<ToneKey, Partial<TileVM>> = {
    cast: { sec: '8', state: 'casting' },
    none: { sec: '', state: 'gone', hl: true },
    on: { sec: '15' },
};

/** Each state of a 爆發提示 item, in its own colour and opacity. */
function burstStates(t: TileVM, item: CcItem, look: CcLook): { tile: TileVM; caption: string }[] {
    const named = item.id === WARCRY_PLAY_ITEM ? { label: t.holderName, fixedLabel: true } : {};
    return toneKeysOf(item.id).filter(k => k !== 'none' || !item.noneOff).map(k => ({
        caption: toneName(item.id, k),
        tile: { ...t, ...(k === 'none' ? {} : named), ...BURST_STATES[k], faint: true, tone: toneOf(item, k), dim: dimOf(item, k, look) },
    }));
}

/** Each state of a 雜項 item with its name. */
function miscStates(s: OverlaySettings, item: CcItem, base: TileVM, self: string): { tile: TileVM; caption: string }[] {
    const mechanic = (m: Partial<Mechanics>) => {
        const map = new Map<string, TileVM[]>([[itemKey(item), []]]);
        addMechanicTiles(map, [item], { ...NO_MECHANICS, ...m }, () => '', s.general.tenths, s.general.gone);
        return map.get(itemKey(item))![0];
    };
    if (item.id === SAFE_ROOM_ITEM) {
        const room = (left: number, target?: { isSelf: boolean }) => mechanic({ safeRoom: { bossId: '', left, target } });
        return [
            { tile: room(item.warnSec + 30), caption: '平常' },
            { tile: room(item.warnSec), caption: '快到了' },
            { tile: room(2, { isSelf: false }), caption: '指定隊友' },
            { tile: room(2, { isSelf: true }), caption: '指定自己' },
        ];
    }
    if (item.id === BALL_ITEM) {
        const ball = (left: number, hits: number) => mechanic({ balls: [{ id: '', left, hits, total: 10 }] });
        return [{ tile: ball(20, 10), caption: '剛出現' }, { tile: ball(12, 6), caption: '出現中' }, { tile: ball(item.warnSec, 3), caption: '快到時間' }];
    }
    if (item.id === FAITH_ITEM) {
        const faith = (active: boolean) => mechanic({ faith: { holder: { id: '', name: self, isSelf: true }, gauge: { value: 62, max: 100 }, active } });
        return [{ tile: faith(false), caption: '離觸發' }, { tile: faith(true), caption: '觸發後' }];
    }
    return [
        { tile: varied(base, item, 0), caption: '平常' }, { tile: varied(base, item, 1), caption: '快結束' },
        ...(item.goneHl ? [{ tile: varied(base, item, 2), caption: '消失' }] : []),
    ];
}

/** `look`: of the frame; `keys`: its items; `title`: what its title row says when shown. */
export interface PreviewFrame { look: SectionLook; keys: readonly string[]; title: string; /** What the page calls it. */ name?: string }

function frameParts(s: OverlaySettings, section: SectionId, { look, keys, title }: PreviewFrame, self: string, width: number): Part[] {
    const src = sectionOf(s, section);
    const mine = (src.items as (CcItem | CooldownSection['items'][number])[]).filter(i => keys.includes(itemKey(i)));
    // Items switched off count only when there is nothing else to show.
    const on = mine.filter(i => i.enabled);
    const byKey = new Map((on.length ? on : mine).map(i => [itemKey(i), { ...i, enabled: true }]));
    const shown = keys.filter(k => byKey.has(k)).slice(0, MAX_ITEMS);
    const sec = { look, items: shown.map(k => byKey.get(k)!) } as CcSection | CooldownSection;
    // With 自身 CC merged into it, the first row of 隊伍 CC is the player.
    const own = (t: TileVM): TileVM => (section === 'ccParty' && s.ccParty.withSelf && (t.holderId === 's1' || t.holderId === 'sample') ? { ...t, holderName: self, isSelf: true } : t);
    const itemOf = (t: TileVM) => { const i = byKey.get(t.key)!; return 'id' in i ? i : undefined; };

    const style = { px: iconPx(look), dim: 'dim' in look ? look.dim : 100, textPx: textPx(look), highlight: s.general };
    const o = {
        title: look.title ? title : '', textPx: style.textPx, bg: bgCss(s, look.bg), pad: look.bg?.pad ?? s.general.bg.pad ?? DEFAULT_PAD, editing: false,
    };
    const scale = s.scale / 100;
    const box = (tiles: TileVM[]) => tilesBox(
        tiles.map(tile => ({ tile, label: labelOf(tile, look, false) })), (width - 2 * EDGE) / scale - 2 * o.pad, style, o, [], null);

    if (section === 'misc') {
        return sampleTiles(sec).flatMap(t => miscStates(s, itemOf(t)!, t, self)).map(x => ({ box: box([x.tile]), caption: x.caption }));
    }
    if (section === 'burst') {
        return sampleTiles(sec).flatMap(t => burstStates(t, itemOf(t)!, look as CcLook)).map(x => ({ box: box([x.tile]), caption: x.caption }));
    }
    if ((section === 'ccParty' || section === 'cooldown') && look.arrange === 'byMember') {
        const tiles = sampleMemberTiles(sec, shown).map((t, n) => varied(own(t), itemOf(t), n + Math.floor(n / 3)));
        const rows = buildMemberGrid(tiles, shown, k => memberClassOf(section, k), look.gap);
        return [{ box: gridBox(rows, t => labelOf(t, look, true), style, o, [], null) }];
    }
    return [{ box: box(sampleTiles(sec).map((t, n) => varied(own(t), itemOf(t), n))) }];
}

export const framePreview = (s: OverlaySettings, section: SectionId, frame: PreviewFrame, self: string): Preview =>
    compose(frameParts(s, section, frame, self, SMALL.width), s.scale / 100);

/** All frames of a page together, named when there are several. */
export function pagePreview(s: OverlaySettings, section: SectionId, frames: readonly PreviewFrame[], self: string): Preview {
    const used = frames.filter(f => f.keys.length);
    const parts = used.flatMap(f => frameParts(s, section, f, self, WIDE.width)
        .map(p => (used.length > 1 ? { ...p, caption: p.caption ?? f.name } : p)));
    return compose(parts, s.scale / 100, WIDE);
}

/** 簡易戰鬥資訊 as wide and with as many rows as in the overlay. */
export const dpsPreview = (s: OverlaySettings, rows: number, width: number): Preview =>
    compose([{ box: dpsBox(sampleDps(), s.dpsLook, rows, dpsFontPx(s.dpsLook), width, bgCss(s, s.dpsLook.bg)) }], s.scale / 100, WIDE);

/** The text box with the given reminders, the first on top. */
export function alertsPreview(s: OverlaySettings, items: Pick<AlertItem, 'text' | 'loud' | 'look'>[], width: number): Preview {
    const list = items.map((x, i) => ({ ...x, key: -1 - i }) as AlertItem);
    return compose([{ box: alertsBox(list, list.length, true, alertPx(s.alerts), width, rgba(s.alerts.bg, s.alerts.opacity), s.alerts.color) }], s.scale / 100, WIDE);
}

export function fieldPreview(s: OverlaySettings, id: 'rocks' | 'orbs', orbsWidth: number): Preview {
    const look = s.mechanics[id];
    const size = dpsFontPx(look), bg = bgCss(s, look.bg), scale = s.scale / 100;
    const { rocks, orbs } = sampleField();
    if (id === 'orbs') return compose([{ box: orbsBox(orbs, size, orbsWidth, bg, s.mechanics.orbs) }], scale);
    const ring = (view: Parameters<typeof fieldBox>[0]) => fieldBox(view, size, 136, bg, s.general.ok);
    return compose([
        { box: ring({ rocks: [], orbs: [], soon: { sec: 2 } }), caption: '快落下' }, { box: ring({ rocks, orbs: [] }), caption: '落下後' },
    ], Math.min(scale, 0.9));
}
