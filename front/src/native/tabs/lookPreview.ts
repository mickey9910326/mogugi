// The example beside the appearance settings: drawn by the same code as the overlay, with made-up data.
import { buildMemberGrid } from '@/lib/memberGrid';
import { memberClassOf, type SectionLook } from '@/lib/overlayFrames';
import type { Rect } from '@/lib/overlayLayout';
import type { OverlaySettings } from '@/lib/overlaySettings';
import {
    BALL_ITEM, DEFAULT_PAD, dpsFontPx, iconPx, itemKey, SAFE_ROOM_ITEM, textPx, toneOf, WARCRY_PLAY_ITEM,
    type CcItem, type CcSection, type CooldownSection, type PanelBg, type SectionId,
} from '@/lib/overlaySections';
import { addMechanicTiles, type Holder, type Mechanics, type TileVM } from '@/lib/overlayTiles';
import { TUAIRIM_CC } from '@/lib/tuairim';
import { SAMPLE_NAMES, sampleField, sampleMemberTiles, sampleTiles } from '@/overlay/sampleData';
import { labelOf, rgba, sectionOf } from '@/overlay/sectionView';
import { add, C, emptyLayer, fieldBox, gridBox, orbsBox, text, textWidth, tilesBox, type Box, type Layer } from '../overlayDraw';

/** The box in the settings page; `top` leaves room for its heading. */
const WIDTH = 290, EDGE = 12, TOP = 30, GAP = 12, CAPTION = 11;
const MIN_HEIGHT = 110;
const MAX_ITEMS = 6;

export interface Preview { w: number; h: number; layer: Layer }
interface Part { box: Box; caption?: string }

const bgCss = (s: OverlaySettings, bg: PanelBg | null) => { const b = bg ?? s.general.bg; return rgba(b.color, b.alpha); };

/** Puts the boxes side by side at the overlay's scale; one too wide for the preview is shrunk to fit. */
function compose(parts: Part[], scale: number): Preview {
    const layer = emptyLayer();
    const room = WIDTH - 2 * EDGE;
    let x = EDGE, y = TOP, line = 0;
    for (const { box, caption } of parts) {
        const ink: Rect = box.ink;
        if (ink.w <= 0) continue;
        const k = Math.min(scale, room / ink.w);
        const cw = caption ? Math.ceil(textWidth(caption, CAPTION)) + 1 : 0;
        const w = Math.max(ink.w * k, cw), h = ink.h * k + (caption ? CAPTION * 1.5 : 0);
        if (x > EDGE && x + w > WIDTH - EDGE) { x = EDGE; y += line + GAP; line = 0; }
        add(layer, box.layer, (x + (w - ink.w * k) / 2) / k - ink.l, y / k - ink.t, k);
        if (caption) text(layer, x, y + ink.h * k, CAPTION * 1.5, caption, CAPTION, { w, center: true, color: C.white, alpha: 0.75 });
        x += w + GAP;
        line = Math.max(line, h);
    }
    return { w: WIDTH, h: Math.max(MIN_HEIGHT, Math.ceil(y + line + EDGE)), layer };
}

/** The n-th example of a list shows the n-th state, so all of them can be seen. */
function varied(t: TileVM, item: CcItem | undefined, n: number): TileVM {
    if (!item) return n % 2 ? { ...t, sec: 'OK', state: 'ready', hl: true, mask: 0 } : t;
    if (n % 3 === 1) return { ...t, sec: String(item.warnSec), state: 'warn', hl: item.warnHl, faint: false };
    if (n % 3 === 2 && item.goneHl) return { ...t, sec: '', state: 'gone', hl: true, faint: false };
    return { ...t, sec: String(item.warnSec + 15) };
}

function burstTile(t: TileVM, item: CcItem, n: number): TileVM {
    const at = { ...t, faint: true };
    if (item.id === WARCRY_PLAY_ITEM) return { ...at, label: t.holderName, itemLabel: t.holderName, fixedLabel: true, sec: '8', state: 'casting', tone: toneOf(item, 'cast') };
    if (n % 2 && !item.noneOff) return { ...at, sec: '', state: 'gone', hl: true, tone: toneOf(item, 'none') };
    return { ...at, sec: '15', tone: toneOf(item, 'on') };
}

/** Each state of a 雜項 item with its name. */
function miscStates(s: OverlaySettings, item: CcItem, base: TileVM, self: string): { tile: TileVM; caption: string }[] {
    const mechanic = (m: Partial<Mechanics>) => {
        const map = new Map<string, TileVM[]>([[itemKey(item), []]]);
        addMechanicTiles(map, [item], { safeRoom: null, balls: [], ...m }, () => '', s.general.tenths, s.general.gone);
        return map.get(itemKey(item))![0];
    };
    if (item.id === SAFE_ROOM_ITEM) {
        const room = (left: number, target?: Holder) => mechanic({ safeRoom: { bossId: '', left, target } });
        return [
            { tile: room(item.warnSec + 30), caption: '平常' },
            { tile: room(item.warnSec), caption: '快到了' },
            { tile: room(2, { id: 'a', name: SAMPLE_NAMES[0], isSelf: false }), caption: '指定隊友' },
            { tile: room(2, { id: 'b', name: self, isSelf: true }), caption: '指定自己' },
        ];
    }
    if (item.id === BALL_ITEM) return [{ tile: mechanic({ balls: [{ id: '', left: 12, hits: 6, total: 10 }] }), caption: '出現中' }];
    const ok = { tile: varied(base, item, 0), caption: '平常' };
    if (item.ids.includes(TUAIRIM_CC)) {
        return [ok, { tile: { ...base, label: '1:20', fixedLabel: true, sec: '62%', state: 'cooling', faint: false, mask: 0.38 }, caption: '累積中' }];
    }
    return [
        ok, { tile: varied(base, item, 1), caption: '快結束' },
        ...(item.goneHl ? [{ tile: varied(base, item, 2), caption: '消失' }] : []),
    ];
}

/** `look`: of the frame; `keys`: its items; `title`: what its title row says when shown. */
export function framePreview(s: OverlaySettings, section: SectionId, look: SectionLook, keys: readonly string[], title: string, self: string): Preview {
    const src = sectionOf(s, section);
    const mine = (src.items as (CcItem | CooldownSection['items'][number])[]).filter(i => keys.includes(itemKey(i)));
    // Items switched off count only when there is nothing else to show.
    const on = mine.filter(i => i.enabled);
    const byKey = new Map((on.length ? on : mine).map(i => [itemKey(i), { ...i, enabled: true }]));
    const shown = keys.filter(k => byKey.has(k)).slice(0, MAX_ITEMS);
    const sec = { look, items: shown.map(k => byKey.get(k)!) } as CcSection | CooldownSection;
    const itemOf = (t: TileVM) => { const i = byKey.get(t.key)!; return 'id' in i ? i : undefined; };

    const style = { px: iconPx(look), dim: 'dim' in look ? look.dim : 100, textPx: textPx(look), highlight: s.general };
    const o = {
        title: look.title ? title : '', textPx: style.textPx, bg: bgCss(s, look.bg), pad: look.bg?.pad ?? s.general.bg.pad ?? DEFAULT_PAD, editing: false,
    };
    const scale = s.scale / 100;
    const box = (tiles: TileVM[]) => tilesBox(
        tiles.map(tile => ({ tile, label: labelOf(tile, look, false) })), (WIDTH - 2 * EDGE) / scale - 2 * o.pad, style, o, [], null);

    if (section === 'misc') {
        return compose(sampleTiles(sec).flatMap(t => miscStates(s, itemOf(t)!, t, self))
            .map(x => ({ box: box([x.tile]), caption: x.caption })), scale);
    }
    if (section === 'burst') return compose([{ box: box(sampleTiles(sec).map((t, n) => burstTile(t, itemOf(t)!, n))) }], scale);
    if ((section === 'ccParty' || section === 'cooldown') && look.arrange === 'byMember') {
        const tiles = sampleMemberTiles(sec, shown).map((t, n) => varied(t, itemOf(t), n + Math.floor(n / 3)));
        const rows = buildMemberGrid(tiles, shown, k => memberClassOf(section, k), look.gap);
        return compose([{ box: gridBox(rows, t => labelOf(t, look, true), style, o, [], null) }], scale);
    }
    return compose([{ box: box(sampleTiles(sec).map((t, n) => varied(t, itemOf(t), n))) }], scale);
}

export function fieldPreview(s: OverlaySettings, id: 'rocks' | 'orbs', orbsWidth: number): Preview {
    const look = s.mechanics[id];
    const size = dpsFontPx(look), bg = bgCss(s, look.bg), scale = s.scale / 100;
    const { rocks, orbs } = sampleField();
    if (id === 'orbs') return compose([{ box: orbsBox(orbs, size, orbsWidth, bg) }], scale);
    const ring = (view: Parameters<typeof fieldBox>[0]) => fieldBox(view, size, 136, bg, s.general.ok);
    return compose([
        { box: ring({ rocks: [], orbs: [], soon: { sec: 2 } }), caption: '快落下' }, { box: ring({ rocks, orbs: [] }), caption: '落下後' },
    ], Math.min(scale, 0.9));
}
