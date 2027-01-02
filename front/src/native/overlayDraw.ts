// Works out where everything in an overlay frame goes, so the windows only draw boxes, icons and texts.
// Positions are in stage units, before the scale setting.
import { ref } from 'vue';
import type { DpsOverlayVM } from '@/lib/overlayModel';
import type { FieldView, OrbView } from '@/lib/fieldMarks';
import type { GridRow } from '@/lib/memberGrid';
import type { Rect } from '@/lib/overlayLayout';
import { ORB_COLORS, type DpsLook, type OrbColor } from '@/lib/overlaySections';
import type { TileVM } from '@/lib/overlayTiles';
import { formatDuration, humanReadableNumber } from '@/lib/util';
import type { AlertItem } from '@/overlay/useOverlayData';
import { rgb } from './colors';

export const C = {
    text: rgb('#d6d9df'), white: 0xffffff, accent: rgb('#e8a33d'), number: rgb('#f0c060'), deep: rgb('#0e1013'),
    dim: rgb('#6b7280'), edit: rgb('#4f9fd6'), warn: rgb('#e0b040'), loud: rgb('#ffd75e'),
};

export interface DrawRect { x: number; y: number; w: number; h: number; color: number; alpha: number; radius: number; border: number; line: number }
export interface DrawText {
    x: number; y: number; w: number; h: number; text: string; size: number; bold: boolean; mono: boolean; color: number; alpha: number;
    center: boolean; elide: boolean; shadow: boolean; /** Set for a loud alert: a new value starts its pulse. */ pulse: number;
}
export interface DrawTile {
    x: number; y: number; px: number; kind: string; id: number; alpha: number; gone: boolean; /** Pie of the cooldown left, as path commands in icon units 0..100. */ sweep: string;
    /** -1: no highlight. */ border: number; glow: boolean; sec: string; secw: number; badge: number; ink: number; unit: number;
}
export interface DrawPath { d: string; color: number; alpha: number; /** 0 fills the shape. */ width: number }
export interface Layer { paths: DrawPath[]; rects: DrawRect[]; tiles: DrawTile[]; texts: DrawText[] }
export interface Box { h: number; /** What is painted, panel and glow included. */ ink: Rect; layer: Layer; keys: { key: string; r: Rect }[] }

export const emptyLayer = (): Layer => ({ paths: [], rects: [], tiles: [], texts: [] });

const widths = new Map<string, number>();
const fonts = ref(0);
let drop: number | undefined;
/** Forgets the widths, and works out again what was placed by them. */
export function fontChanged(): void { widths.clear(); drop = undefined; fonts.value++; }

/** The width of a text in px. */
export function textWidth(text: string, size: number, bold = false, mono = false): number {
    void fonts.value;
    const key = `${+bold}${+mono}${text}`;
    let w = widths.get(key);
    if (w === undefined) {
        if (widths.size > 2000) widths.clear();
        widths.set(key, w = __host.textWidth(text, bold, mono));
    }
    return w * size;
}

type TextOpts = Partial<Omit<DrawText, 'x' | 'y' | 'h' | 'text' | 'size'>>;
export function text(l: Layer, x: number, y: number, h: number, s: string, size: number, o: TextOpts = {}): number {
    const w = o.w ?? Math.ceil(textWidth(s, size, o.bold, o.mono) + 0.5);
    if (o.mono) y += (drop ??= __host.figureDrop()) * size;
    l.texts.push({ x, y, h, text: s, size, bold: false, mono: false, color: C.text, alpha: 1, center: false, elide: false, shadow: true, pulse: 0, ...o, w });
    return w;
}
export function rect(l: Layer, r: Rect, color: number, alpha: number, o: Partial<DrawRect> = {}): void {
    l.rects.push({ x: r.l, y: r.t, w: r.w, h: r.h, color, alpha, radius: 0, border: 0, line: 0, ...o });
}

/** 'rgba(r,g,b,a)' of sectionView as a number and an alpha. */
export function panelColor(css: string): { color: number; alpha: number } {
    const [r, g, b, a] = (/rgba\((.*)\)/.exec(css)?.[1] ?? '0,0,0,0').split(',').map(Number);
    return { color: (r << 16) | (g << 8) | b, alpha: a };
}
const panel = (l: Layer, r: Rect, bg: string) => {
    const { color, alpha } = panelColor(bg);
    if (alpha > 0) rect(l, r, color, alpha, { radius: 4 });
};

const LINE = 1.5;

export function dpsBox(vm: DpsOverlayVM, look: DpsLook, rowsMax: number, size: number, width: number, bg: string): Box {
    const layer = emptyLayer();
    const row = size * LINE;
    const right = width - 6;
    let y = 4;
    const { boss } = vm;
    const t = look.top;
    const hasPct = t.hpPct && !!boss && boss.hpPct !== null;
    const hasLife = t.hpLeft && !!boss && boss.life !== null;
    const hasBoss = !!boss && (t.boss || hasPct || hasLife);
    const hasTime = t.time && vm.fightSec !== null;
    if (hasBoss || hasTime || t.partyDps) {
        let x = 6;
        const num = (s: string) => { x += text(layer, x, y, row, s, size, { bold: true, mono: true, color: C.number }); };
        const space = size * 0.3;
        if (hasBoss) {
            if (t.boss) x += text(layer, x, y, row, boss.name, size) + space;
            if (hasPct) { num(`${boss.hpPct!.toFixed(1)}%`); x += space; }
            if (hasLife) num(humanReadableNumber(boss.life!));
            else x -= space;
            x += 12;
        }
        if (hasTime) { num(formatDuration(vm.fightSec!)); x += 12; }
        if (t.partyDps) { x += text(layer, x, y, row, '隊伍', size) + space; num(humanReadableNumber(vm.partyDps)); }
        y += row + 3;
        rect(layer, { l: 6, t: y, w: width - 12, h: 1 }, C.white, 0.15);
        y += 4;
    }
    const figure = { bold: true, mono: true, color: C.number };
    const wide = (s: string) => Math.ceil(textWidth(s, size, true, true) + 0.5);
    const rows = vm.rows.slice(0, Math.max(0, rowsMax)).map(r => ({
        r, cols: [
            look.columns.share && `${(r.share * 100).toFixed(1)}%`, look.columns.total && humanReadableNumber(r.total),
            look.columns.dps && humanReadableNumber(r.dps),
        ].filter((c): c is string => typeof c === 'string'),
    }));
    // From the right: each column is as wide as its widest figure.
    const widest = (rows[0]?.cols ?? []).map((_, i) => Math.max(...rows.map(x => wide(x.cols[i]))));
    for (const { r, cols } of rows) {
        let x = right;
        cols.forEach((c, i) => {
            const w = wide(c);
            text(layer, x - w, y, row, c, size, { ...figure, w });
            x -= widest[i] + 10;
        });
        text(layer, 6, y, row, r.name, size, { w: Math.max(0, x - 6), elide: true, color: r.isSelf ? C.accent : C.text });
        y += row;
    }
    const r = { l: 0, t: 0, w: width, h: y + 4 };
    panelFirst(layer, r, bg);
    return { h: r.h, ink: r, layer, keys: [] };
}
function panelFirst(l: Layer, r: Rect, bg: string) {
    const rest = l.rects;
    l.rects = [];
    panel(l, r, bg);
    l.rects.push(...rest);
}

/** Breaks a text into lines no wider than `max`; at least one letter each. */
/**
 * The widths of a name tag's texts in `room`: where it is short the note goes first, then the end of the name.
 * `fixed` is all else in the tag, `gap` the space before the note.
 */
export function fitTag(room: number, fixed: number, name: number, note: number, gap: number, least: number): { name: number; note: number } {
    if (fixed + name + gap + note <= room) return { name, note };
    return { name: Math.min(name, Math.max(least, room - fixed)), note: 0 };
}

export function wrap(s: string, max: number, widthOf: (s: string) => number): string[] {
    const out: string[] = [];
    let line = '';
    for (const word of s.match(/[\x21-\x7e]+|\s+|[^]/gu) ?? []) {
        if (!line || widthOf(line + word) <= max) { line += word; continue; }
        out.push(line.trimEnd());
        line = word.trimStart();
    }
    if (line || !out.length) out.push(line);
    return out;
}

export function alertsBox(items: AlertItem[], maxRows: number, bottom: boolean, size: number, width: number, bg: string, ink = '#ffffff'): Box {
    const layer = emptyLayer();
    const latest = items.slice(-maxRows);
    if (!bottom) latest.reverse();
    let y = 0;
    for (const a of latest) {
        const own = a.look?.px ?? size;
        const px = a.loud ? own * 2 : own;
        const h = px * 1.4;
        if (y) y += 4;
        y += 2;
        for (const s of wrap(a.text, width - 16, t => textWidth(t, px, !!a.loud))) {
            text(layer, 8, y, h, s, px, { bold: !!a.loud, color: a.look?.color ? rgb(a.look.color) : a.loud ? C.loud : rgb(ink), pulse: a.loud ? a.key : 0 });
            y += h;
        }
        const small = Math.max(10, Math.round(own * 0.85));
        for (const s of a.sub ? wrap(a.sub, width - 16, t => textWidth(t, small)) : []) {
            text(layer, 8, y, small * 1.4, s, small, { alpha: 0.8, color: a.look?.color ? rgb(a.look.color) : rgb(ink) });
            y += small * 1.4;
        }
        y += 2;
    }
    const r = { l: 0, t: 0, w: width, h: y };
    if (y) panelFirst(layer, r, bg);
    return { h: y, ink: r, layer, keys: [] };
}

const RING = 60;

/** 175.8M: one decimal keeps the figures of an orb on one line. */
function shortLife(n: number): string {
    const [unit, div] = n >= 1e9 ? ['B', 1e9] : n >= 1e6 ? ['M', 1e6] : ['K', 1e3];
    return `${(n / (div as number)).toFixed(1)}${unit}`;
}

/** A round outline of dots: rects scale with the frame, paths do not. */
function dottedRing(l: Layer, p: { x: number; y: number }, r: number): void {
    for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5;
        rect(l, { l: p.x + r * Math.sin(a) - 1.25, t: p.y - r * Math.cos(a) - 1.25, w: 2.5, h: 2.5 }, C.warn, 1, { radius: 1.25 });
    }
}

/** A line per orb over its life bar: its clock, the part of its life left and the figures, in columns. */
export function orbsBox(orbs: OrbView[], size: number, width: number, bg: string, colors: Record<OrbColor, string> = ORB_COLORS): Box {
    const layer = emptyLayer();
    const h = Math.ceil(size * LINE), pad = 6, gap = Math.round(size * 0.6);
    const ink = rgb(colors.text);
    const o = { bold: true, color: ink };
    const wClock = Math.ceil(textWidth('12點', size, true) + 0.5), wPct = Math.ceil(textWidth('100%', size, true) + 0.5);
    orbs.forEach((orb, i) => {
        const y = 2 + i * h;
        const right = (s: string, x: number, color: number) => {
            const w = Math.ceil(textWidth(s, size, true) + 0.5);
            text(layer, x - w, y, h, s, size, { ...o, color, w });
        };
        right(`${orb.clock}點`, pad + wClock, rgb(colors.clock));
        if (orb.life === null || !orb.max) return;
        right(`${Math.ceil(orb.life / orb.max * 100)}%`, pad + wClock + gap + wPct, ink);
        text(layer, pad + wClock + gap + wPct + gap / 2, y, h, `- ${shortLife(orb.life)}/${shortLife(orb.max)}`, size, o);
    });
    // A large font may need more room than the frame has.
    const w = Math.max(width, ...layer.texts.map(t => t.x + t.w + pad));
    orbs.forEach((orb, i) => {
        if (orb.life === null || !orb.max) return;
        const bar = { l: 2, t: 3 + i * h, w: w - 4, h: h - 2 };
        rect(layer, bar, C.deep, 0.45, { radius: 2 });
        const part = Math.min(1, Math.max(0, orb.life / orb.max));
        if (part > 0) rect(layer, { ...bar, w: bar.w * part }, rgb(colors.bar), 0.65, { radius: 2 });
    });
    const r = { l: 0, t: 0, w, h: orbs.length ? orbs.length * h + 4 : 0 };
    if (orbs.length) panelFirst(layer, r, bg);
    return { h: r.h, ink: layer.texts.map(t => ({ l: t.x, t: t.y, w: t.w, h: t.h })).reduce(union, r), layer, keys: [] };
}

/** The clock face, 12 up, with the rocks on the ring. */
export function fieldBox(vm: FieldView, size: number, width: number, bg: string, ok: string): Box {
    const layer = emptyLayer();
    if (!vm.rocks.length && !vm.soon) return { h: 0, ink: { l: 0, t: 0, w: 0, h: 0 }, layer, keys: [] };
    const cx = width / 2, cy = RING + 10;
    const at = (clock: number, r: number) => ({ x: cx + r * Math.sin(clock * Math.PI / 6), y: cy - r * Math.cos(clock * Math.PI / 6) });
    const circle = (p: { x: number; y: number }, r: number, color: number, alpha: number, line: number) =>
        rect(layer, { l: p.x - r, t: p.y - r, w: 2 * r, h: 2 * r }, color, alpha, { radius: r, border: 2, line });
    const done = vm.rocks.length === 4 && vm.rocks.every(r => r.state === 'done');
    const okColor = rgb(ok);
    const back = panelColor(bg);
    circle({ x: cx, y: cy }, RING, back.color, back.alpha, done ? okColor : C.dim);
    const ink: Rect = { l: cx - RING - 8, t: 0, w: 2 * RING + 16, h: 2 * cy };
    const soon = vm.soon ? [3, 6, 9, 12] : [];
    for (const clock of new Set(vm.rocks.map(m => m.clock).concat(soon))) {
        const p = at(clock, RING - 18);
        text(layer, p.x - 10, p.y - 7, 14, String(clock), 10, { w: 20, center: true, alpha: 0.55 });
    }
    for (const clock of soon) dottedRing(layer, at(clock, RING), 8);
    if (vm.soon) {
        const { sec } = vm.soon;
        const big = sec === null ? size : size * 2;
        text(layer, cx - RING + 14, cy - big * 0.75, big * LINE, sec === null ? '隕石將至' : String(sec), big, { w: 2 * RING - 28, center: true, bold: true, color: C.warn });
    }
    for (const r of vm.rocks) {
        const color = done ? okColor : r.state === 'on' ? C.text : C.accent;
        circle(at(r.clock, RING), 8, color, r.state === 'on' && !done ? 0 : 1, color);
    }
    return { h: 2 * cy, ink, layer, keys: [] };
}

export interface TileStyle { px: number; dim: number; textPx: number; highlight: { warn: string; gone: string; ok: string } }

/** The part of the icon still covered by a cooldown, clockwise from the top, as a polygon in a 100 px square. */
export function sweepPath(part: number): string {
    if (part <= 0) return '';
    if (part >= 1) return 'M0 0L100 0L100 100L0 100Z';
    const a = part * 2 * Math.PI;
    let d = 'M50 50L50 0';
    [[45, '100 0'], [135, '100 100'], [225, '0 100'], [315, '0 0']].forEach(([deg, p]) => {
        if ((deg as number) < part * 360) d += `L${p}`;
    });
    const dx = Math.sin(a), dy = -Math.cos(a);
    const k = 50 / Math.max(Math.abs(dx), Math.abs(dy));
    return `${d}L${(50 + dx * k).toFixed(1)} ${(50 + dy * k).toFixed(1)}Z`;
}

const labelSize = (s: TileStyle) => s.textPx - 1;
const tileWidth = (label: string, s: TileStyle) => Math.max(s.px, Math.min(label ? Math.ceil(textWidth(label, labelSize(s))) : 0, s.px + 4));
const tileHeight = (label: string, s: TileStyle) => s.px + (label ? 1 + labelSize(s) * 1.2 : 0);

/** A dashed border of small rects: add() keeps rects and scales them, not paths. */
function dashedRing(l: Layer, r: Rect, color: number): void {
    const gap = 3, line = 2;
    const n = Math.max(3, Math.round((r.w + gap) / 9));
    const on = (r.w - (n - 1) * gap) / n;
    for (let i = 0; i < n; i++) {
        const at = i * (on + gap);
        for (const d of [
            { l: r.l + at, t: r.t, w: on, h: line }, { l: r.l + at, t: r.t + r.h - line, w: on, h: line },
            { l: r.l, t: r.t + at, w: line, h: on }, { l: r.l + r.w - line, t: r.t + at, w: line, h: on },
        ]) rect(l, d, color, 1);
    }
}

/** Draws a tile with its top left corner at x, y. */
export function drawTile(l: Layer, t: TileVM, label: string, x: number, y: number, s: TileStyle): Rect {
    const w = tileWidth(label, s);
    const h = tileHeight(label, s);
    // warn, safe and gone only light up with the highlight option; ready is always styled.
    const lit = t.state === 'ready' || t.hl ? t.state : 'ok';
    const color = t.tone ? rgb(t.tone) : lit === 'warn' || lit === 'cooling' ? rgb(s.highlight.warn) : lit === 'gone' ? rgb(s.highlight.gone)
        : lit === 'safe' || lit === 'ready' ? rgb(s.highlight.ok) : -1;
    const alpha = t.faint ? (t.dim ?? s.dim) / 100 : 1;
    const marked = color >= 0 && lit !== 'gone';
    const casting = t.state === 'casting';
    l.tiles.push({
        x: x + (w - s.px) / 2, y, px: s.px, kind: t.icon.kind === 'skill' ? 'skill' : 'cc', id: Number(t.icon.id), alpha, gone: lit === 'gone',
        sweep: t.state === 'cooling' ? sweepPath(t.mask) : '', border: casting ? -1 : color, glow: color >= 0 && !casting, sec: t.sec, unit: 1,
        secw: t.sec ? Math.ceil(textWidth(t.sec, 12, true, true)) + 4 : 0, badge: marked ? color : -1, ink: marked ? C.deep : C.white,
    });
    if (casting) dashedRing(l, { l: x + (w - s.px) / 2 - 2, t: y - 2, w: s.px + 4, h: s.px + 4 }, t.tone ? color : C.warn);
    if (label) {
        const size = labelSize(s);
        const full = textWidth(label, size);
        // A name wider than its icon is cut, not shortened with dots.
        text(l, x, y + s.px + 1, size * 1.2, label, size, {
            w, center: full <= w, color: color >= 0 && lit !== 'ready' ? color : C.text, bold: lit === 'gone', alpha,
        });
    }
    return { l: x, t: y, w, h };
}

interface HugOpts { title: string; textPx: number; bg: string; pad: number; editing: boolean }
/** Finishes a frame whose panel ends at its content. */
function hug(layer: Layer, right: number, bottom: number, keys: Box['keys'], o: HugOpts): Box {
    const h = Math.max(bottom, 0);
    const p = o.pad;
    const r = right > 0 ? { l: -p, t: -p, w: right + 2 * p, h: h + 2 * p } : { l: 0, t: 0, w: 0, h };
    if (right > 0) panelFirst(layer, r, o.bg);
    // Highlighted tiles glow a little past their border.
    const g = Math.max(p, 5);
    const ink = right > 0 ? { l: -g, t: -g, w: right + 2 * g, h: h + 2 * g } : r;
    return { h, ink, layer, keys };
}
function titleOn(layer: Layer, o: HugOpts): { right: number; y: number } {
    if (!o.title) return { right: 0, y: 0 };
    const h = o.textPx * 1.4;
    return { right: text(layer, 0, 0, h, o.title, o.textPx, { bold: true, color: C.white, alpha: 0.85 }), y: h + 2 };
}
const bar = (l: Layer, r: Rect) => rect(l, r, C.accent, 1, { radius: 2 });

/** Tiles side by side, wrapped at the frame's width. `insertAt` counts keys. */
export function tilesBox(tiles: { tile: TileVM; label: string }[], width: number, s: TileStyle, o: HugOpts, lifted: string[], insertAt: number | null): Box {
    const layer = emptyLayer();
    const head = titleOn(layer, o);
    const keys: Box['keys'] = [];
    type Entry = { w: number; h: number; draw: (x: number, y: number, h: number) => void };
    const entries: Entry[] = [];
    const seen = new Set<string>();
    let placed = insertAt === null;
    const barEntry: Entry = { w: 3, h: 0, draw: (x, y, h) => bar(layer, { l: x, t: y, w: 3, h: Math.max(h, 24) }) };
    for (const { tile, label } of tiles) {
        if (lifted.includes(tile.key)) continue;
        const first = !seen.has(tile.key);
        if (first && !placed && seen.size === insertAt) { entries.push(barEntry); placed = true; }
        seen.add(tile.key);
        entries.push({
            w: tileWidth(label, s), h: tileHeight(label, s),
            draw: (x, y) => { keys.push({ key: tile.key, r: drawTile(layer, tile, label, x, y, s) }); },
        });
    }
    if (!placed) entries.push(barEntry);

    let { y, right } = head;
    let bottom = y;
    for (let i = 0; i < entries.length;) {
        const line: Entry[] = [];
        for (let w = 0; i < entries.length && (!line.length || w + entries[i].w <= width); i++) { line.push(entries[i]); w += entries[i].w + 6; }
        const h = Math.max(...line.map(e => e.h));
        let x = 0;
        for (const e of line) { e.draw(x, y, h); x += e.w + 6; }
        right = Math.max(right, x - 6);
        bottom = y + h;
        y = bottom + 4;
    }
    if (o.editing) bottom = Math.max(bottom, head.y + 24);
    return hug(layer, right, bottom, keys, o);
}

/** One row per member: the name, then one column per kind of item. */
export function gridBox(rows: GridRow[], labelOf: (t: TileVM) => string, s: TileStyle, o: HugOpts, lifted: string[], insertAt: number | null): Box {
    const layer = emptyLayer();
    const head = titleOn(layer, o);
    const keys: Box['keys'] = [];
    const cell = (r: GridRow, i: number) => { const c = r.cells[i]; return c && !lifted.includes(c.key) ? c : null; };
    const cols = (rows[0]?.cells ?? []).map((_, i) => i).filter(i => rows.some(r => cell(r, i)));
    const nameSize = s.textPx + 2;
    const nameH = Math.max(s.px, nameSize * 1.2);
    const nameW = Math.min(nameSize * 6, Math.max(0, ...rows.map(r => Math.ceil(textWidth(r.name, nameSize)))));
    const xs = [nameW + 6];
    for (const i of cols) xs.push(xs.at(-1)! + 6 + Math.max(0, ...rows.map(r => { const c = cell(r, i); return c ? tileWidth(labelOf(c), s) : 0; })));
    let y = head.y;
    let right = Math.max(head.right, nameW);
    for (const r of rows) {
        let h = nameH;
        text(layer, 0, y, nameH, r.name, nameSize, { w: nameW, elide: true, color: C.white, alpha: 0.85 });
        cols.forEach((i, n) => {
            const c = cell(r, i);
            if (!c) return;
            const at = drawTile(layer, c, labelOf(c), xs[n], y, s);
            keys.push({ key: c.key, r: at });
            h = Math.max(h, at.h);
            right = Math.max(right, at.l + at.w);
        });
        y += h + 4;
    }
    const bottom = rows.length ? y - 4 : y;
    if (insertAt !== null) bar(layer, { l: xs[Math.min(insertAt, cols.length)] - 4, t: head.y, w: 3, h: bottom - head.y });
    return hug(layer, right, bottom, keys, o);
}

/** Adds `from` to `to`, moved by dx, dy, then scaled; `alpha` fades all of it. */
export function add(to: Layer, from: Layer, dx: number, dy: number, k: number, alpha = 1): void {
    for (const r of from.rects) to.rects.push({ ...r, x: (r.x + dx) * k, y: (r.y + dy) * k, w: r.w * k, h: r.h * k, radius: r.radius * k, border: r.border * k, alpha: r.alpha * alpha });
    for (const t of from.texts) to.texts.push({ ...t, x: (t.x + dx) * k, y: (t.y + dy) * k, w: t.w * k, h: t.h * k, size: t.size * k, alpha: t.alpha * alpha });
    for (const t of from.tiles) to.tiles.push({ ...t, x: (t.x + dx) * k, y: (t.y + dy) * k, px: t.px * k, unit: k, alpha: t.alpha * alpha });
}

/** Groups what overlaps: one window each, so panels never cover a neighbour's icons. */
export function clusters<T extends { ink: Rect }>(items: T[]): T[][] {
    const out: { r: Rect; items: T[] }[] = [];
    for (const it of items) {
        let g = { r: it.ink, items: [it] };
        for (let i = 0; i < out.length;) {
            const o = out[i];
            const apart = o.r.l >= g.r.l + g.r.w || g.r.l >= o.r.l + o.r.w || o.r.t >= g.r.t + g.r.h || g.r.t >= o.r.t + o.r.h;
            if (apart) { i++; continue; }
            out.splice(i, 1);
            g = { r: union(o.r, g.r), items: [...o.items, ...g.items] };
            i = 0;
        }
        out.push(g);
    }
    return out.map(g => g.items);
}
export function union(a: Rect, b: Rect): Rect {
    const l = Math.min(a.l, b.l), t = Math.min(a.t, b.t);
    return { l, t, w: Math.max(a.l + a.w, b.l + b.w) - l, h: Math.max(a.t + a.h, b.t + b.h) - t };
}
