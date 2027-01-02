// The overlay: one small window per group of frames while it is locked, the whole stage while it is edited.
import { computed, reactive, ref } from 'vue';
import { emitDesktop } from '@/lib/desktopBridge';
import { memberCellDisabled, memberRows, storedMember, type MemberKey } from '@/lib/memberFilter';
import type { ComponentDef } from '@/lib/overlayComponents';
import type { Rect } from '@/lib/overlayLayout';
import { OV, type Anchor } from '@/lib/overlayProtocol';
import { actorManager, liveParty, ownerCharacterName } from '@/store';
import { bgOf, fontPxOf, frameName, labelOf, padOf, textPxOf, tileLook } from '@/overlay/sectionView';
import { useOverlayFrames } from '@/overlay/useOverlayFrames';
import type { Side } from '@/overlay/layoutDrag';
import { setMaxRest } from './load';
import { onHost } from './prelude';
import { onActions, publish } from './view';
import { mount } from './vue';
import {
    add, alertsBox, C, clusters, dpsBox, drawTile, emptyLayer, fieldBox, fitTag, fontChanged, gridBox, orbsBox, rect, text, tilesBox, textWidth, union,
    type Box, type Layer, type TileStyle,
} from './overlayDraw';

const GLYPH: Record<Anchor, string> = { tl: '↖', tr: '↗', bl: '↙', br: '↘', center: '◎' };
const NAME: Record<Anchor, string> = { tl: '左上', tr: '右上', bl: '左下', br: '右下', center: '中心' };
const ANCHORS: Anchor[] = ['tl', 'tr', 'bl', 'br', 'center'];
const MEMBER_COLS: MemberKey[] = ['all', 'ccParty', 'cooldown', 'playing'];
/** Sizes of the editor's handles in window px; they do not follow the scale setting. */
const BADGE = 24;
const HANDLE = 4;
/** How far around its bar a width handle can still be grabbed. */
const REACH = 3;
const TAG = 18;
/** The least of a name in a tag, and what is kept free for the corner button of the next frame. */
const TAG_NAME = 36;
const TAG_GAP = BADGE / 2 + 2;

/** Something of the editor that can be pressed; the last one hit wins. */
interface Hit { r: Rect; cursor: string; down: (e: PointerEvent) => void }
const inside = (r: Rect, x: number, y: number) => x >= r.l && x < r.l + r.w && y >= r.t && y < r.t + r.h;

const line = (x1: number, y1: number, x2: number, y2: number) => `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
export function dashed(x1: number, y1: number, x2: number, y2: number, on: number, off: number): string {
    const n = Math.hypot(x2 - x1, y2 - y1);
    let d = '';
    for (let a = 0; a < n; a += on + off) {
        const b = Math.min(n, a + on);
        d += line(x1 + (x2 - x1) * a / n, y1 + (y2 - y1) * a / n, x1 + (x2 - x1) * b / n, y1 + (y2 - y1) * b / n);
    }
    return d;
}
const dashedBox = (r: Rect) => dashed(r.l, r.t, r.l + r.w, r.t, 6, 4) + dashed(r.l + r.w, r.t, r.l + r.w, r.t + r.h, 6, 4)
    + dashed(r.l, r.t + r.h, r.l + r.w, r.t + r.h, 6, 4) + dashed(r.l, r.t, r.l, r.t + r.h, 6, 4);

export function start(): void {
    actorManager.value.currentOnly = true;
    setMaxRest(200); // countdowns
    mount(() => {
        const size = reactive({ w: 1920, h: 1080 });
        const known = ref(false);
        onHost('font', fontChanged);
        onHost('stage', (w, h) => { size.w = +w; size.h = +h; known.value = true; });

        const f = useOverlayFrames({
            size,
            height: id => boxes.value[id]?.h,
            tileRects: id => {
                const r = f.rects.value[id];
                return (r ? boxes.value[id]?.keys ?? [] : []).map(k => ({ key: k.key, r: { ...k.r, l: k.r.l + r.l, t: k.r.t + r.t } }));
            },
        });
        const { settings, layouts, editing, scale, viewport, drag, rects } = f;

        const styleOf = (c: ComponentDef): TileStyle => ({
            ...tileLook(settings.value, c, layouts.value), textPx: textPxOf(settings.value, c, layouts.value) ?? 12, highlight: settings.value.general,
        });
        function boxOf(c: ComponentDef): Box {
            const s = settings.value;
            const lay = f.layoutFor(c.id);
            const width = drag.value?.id === c.id ? drag.value.w : lay.width;
            const bg = bgOf(s, c, layouts.value);
            if (c.kind === 'dps') return dpsBox(f.dpsVm(c), s.dpsLook, lay.maxRows, fontPxOf(s, c), width, bg);
            if (c.kind === 'alerts') {
                return alertsBox(f.alertItems(c), lay.maxRows, lay.anchor === 'bl' || lay.anchor === 'br', fontPxOf(s, c), width, bg, s.alerts.color);
            }
            if (c.kind === 'orbs') return orbsBox(f.fieldVm(c).orbs, fontPxOf(s, c), width, bg, s.mechanics.orbs);
            if (c.kind === 'rocks') return fieldBox(f.fieldVm(c), fontPxOf(s, c), width, bg, s.general.ok);
            const style = styleOf(c);
            const o = { title: f.titleOf(c), textPx: style.textPx, bg, pad: padOf(s, c, layouts.value), editing: editing.value };
            const rows = f.grids.value[c.id];
            const look = f.lookOf(c);
            if (rows) return gridBox(rows, t => labelOf(t, look, true), style, o, f.liftedIn(c), f.insertIn(c));
            return tilesBox(f.flowTiles(c).map(tile => ({ tile, label: tile.label })), width, style, o, f.liftedIn(c), f.insertIn(c));
        }
        const boxes = computed(() => Object.fromEntries(f.visible.value.map(c => [c.id, boxOf(c)])));
        const placed = (c: ComponentDef) => {
            const box = boxes.value[c.id], r = rects.value[c.id];
            return { id: c.id, box, r, ink: { ...box.ink, l: box.ink.l + r.l, t: box.ink.t + r.t } };
        };

        // ---- Locked: small windows ----
        publish('overlay.windows', () => {
            if (editing.value || !known.value) return [];
            const k = scale.value;
            return clusters(f.visible.value.map(placed).filter(p => p.ink.w > 0 && p.ink.h > 0)).map(list => {
                const u = list.map(p => p.ink).reduce(union);
                // Whole px, so the texts of a window do not blur when its content changes size.
                const x = Math.max(0, Math.floor(u.l * k)), y = Math.max(0, Math.floor(u.t * k));
                const layer = emptyLayer();
                for (const p of list) add(layer, p.box.layer, p.r.l - x / k, p.r.t - y / k, k);
                return {
                    key: list.map(p => p.id).sort()[0], x, y,
                    w: Math.min(size.w - x, Math.ceil((u.l + u.w) * k) - x), h: Math.min(size.h - y, Math.ceil((u.t + u.h) * k) - y), layer,
                };
            });
        }, { every: 50 });

        // ---- Editing: the whole stage ----
        const hits: Hit[] = [];
        const hit = (r: Rect, cursor: string, down: Hit['down']) => { hits.push({ r, cursor, down }); };
        const press = (what: () => void) => (e: PointerEvent) => { if (e.button === 0) what(); };
        const px = (r: Rect): Rect => { const k = scale.value; return { l: r.l * k, t: r.t * k, w: r.w * k, h: r.h * k }; };

        function guides(l: Layer) {
            const { w, h } = size, k = scale.value, vp = viewport.value, d = drag.value;
            rect(l, { l: 0, t: 0, w, h }, C.deep, 0.6);
            if (d && !d.side) {
                const grid = [1, 2].map(i => dashed(w * i / 3, 0, w * i / 3, h, 6, 6) + dashed(0, h * i / 3, w, h * i / 3, 6, 6)).join('');
                l.paths.push({ d: grid, color: C.text, alpha: 0.18, width: 1.5 });
                if (d.cell) rect(l, { l: d.cell.col * w / 3, t: d.cell.row * h / 3, w: w / 3, h: h / 3 }, C.edit, 0.12);
            }
            l.paths.push({ d: line(w / 2, 0, w / 2, h) + line(0, h / 2, w, h / 2), color: C.text, alpha: 0.28, width: 1.5 });
            const comps = f.editorComps.value.filter(c => c.enabled && !c.docked);
            const point = (a: Anchor, r: Rect) => ({
                x: a === 'center' ? r.l + r.w / 2 : a[1] === 'l' ? r.l : r.l + r.w, y: a === 'center' ? r.t + r.h / 2 : a[0] === 't' ? r.t : r.t + r.h,
            });
            const stage = { l: 0, t: 0, ...vp };
            for (const a of ANCHORS) {
                const p = point(a, stage), used = comps.some(c => c.anchor === a), r = used ? 7 : 4.5;
                rect(l, { l: p.x * k - r, t: p.y * k - r, w: 2 * r, h: 2 * r }, used ? C.edit : C.text, used ? 1 : 0.45, { radius: r });
            }
            const links = comps.filter(c => !(d && d.id === c.id && !d.side)).map(c => {
                const a = point(c.anchor, stage), b = point(c.anchor, c.rect);
                return dashed(a.x * k, a.y * k, b.x * k, b.y * k, 4, 3);
            });
            l.paths.push({ d: links.join(''), color: C.edit, alpha: 0.9, width: 1.5 });
        }

        /** How wide the tag over a frame can be before it runs into the next one on its right. */
        function tagRoom(c: ComponentDef): number {
            const r = px(rects.value[c.id]);
            const next = f.visible.value.filter(o => o.id !== c.id && !f.hostOf(o.id)).map(o => px(rects.value[o.id]))
                .filter(o => o.l > r.l && Math.abs(o.t - r.t) < TAG);
            return Math.min(Infinity, ...next.map(o => o.l)) - r.l - TAG_GAP;
        }

        function chrome(l: Layer, c: ComponentDef) {
            const r = px(rects.value[c.id]);
            const lay = f.layoutFor(c.id);
            const on = lay.enabled, fade = on ? 1 : 0.35, docked = !!f.hostOf(c.id);
            const dragging = drag.value?.id === c.id, target = drag.value?.dock === c.id;
            if (rects.value[c.id].clamped && !dragging) l.paths.push({ d: dashedBox(r), color: C.warn, alpha: fade, width: 2 });
            else if (!on) l.paths.push({ d: dashedBox(r), color: C.edit, alpha: fade, width: 1.5 });
            else rect(l, r, 0, 0, { radius: 4, border: target ? 2 : 1.5, line: target || dragging ? C.accent : C.edit });
            hit(r, dragging ? 'grabbing' : 'grab', e => { if (e.button === 0) f.start(c.id, e); });
            for (const k of boxes.value[c.id].keys) {
                const t = px({ ...k.r, l: k.r.l + rects.value[c.id].l, t: k.r.t + rects.value[c.id].t });
                hit(t, 'grab', e => f.tileDown(c.section!, k.key, e));
            }
            if (f.useSample(c)) {
                const w = Math.ceil(textWidth('範例', 10)) + 8;
                rect(l, { l: r.l + r.w - 6 - w, t: r.t + 4, w, h: 15 }, 0, 0, { radius: 3, border: 1, line: C.text });
                text(l, r.l + r.w - 2 - w, r.t + 4, 15, '範例', 10, { alpha: 0.8 * fade });
            }
            // The name tag with its buttons: over the frame, or inside it when another frame is above.
            const name = frameName(settings.value, c, layouts.value);
            const note = `${docked ? '黏合' : NAME[lay.anchor]}${on ? '' : '・已關閉'}`;
            const back = f.isPulled(c) && c.section !== 'misc' ? '↩ 收回' : '';
            const wb = back ? Math.ceil(textWidth(back, 11)) + 9 : 0;
            const rest = 6 + (back ? 6 + wb : 0) + 6 + 24 + 6;
            const { name: wn, note: wt } = fitTag(docked ? Infinity : tagRoom(c), rest, Math.ceil(textWidth(name, 12, true)) + 1, Math.ceil(textWidth(note, 12)) + 1, 6, TAG_NAME);
            const w = rest + wn + (wt ? 6 + wt : 0);
            const tag: Rect = { l: docked ? r.l + r.w - w : r.l, t: docked ? r.t : r.t - TAG, w, h: TAG };
            const ink = { color: C.deep, shadow: false, alpha: fade };
            rect(l, tag, C.edit, fade, { radius: 3 });
            let x = tag.l + 6;
            text(l, x, tag.t, TAG, name, 12, { ...ink, bold: true, w: wn, elide: true });
            x += wn + 6;
            if (wt) {
                text(l, x, tag.t, TAG, note, 12, { ...ink, w: wt, alpha: 0.75 * fade });
                x += wt + 6;
            }
            const side = (s: Side): Rect => {
                const h = Math.min(r.h * 0.5, 20);
                return { l: (s === 'left' ? r.l : r.l + r.w) - HANDLE / 2, t: r.t + (r.h - h) / 2, w: HANDLE, h };
            };
            for (const s of ['left', 'right'] as const) {
                const b = side(s);
                rect(l, b, C.edit, fade, { radius: HANDLE / 2 });
                hit({ l: b.l - REACH, t: b.t - REACH, w: b.w + 2 * REACH, h: b.h + 2 * REACH }, 'ew-resize', e => { if (e.button === 0) f.start(c.id, e, s); });
            }
            hit(tag, 'grab', e => { if (e.button === 0) f.start(c.id, e); });
            if (back) {
                const b = { l: x, t: tag.t + 2, w: wb, h: TAG - 4 };
                rect(l, b, C.deep, 0.35 * fade, { radius: 3 });
                text(l, x + 4, b.t, b.h, back, 11, { ...ink, w: wb - 6 });
                hit(b, 'pointer', press(() => f.recallFrame(c)));
                x += wb + 6;
            }
            const sw = { l: x, t: tag.t + 3, w: 24, h: 12 };
            rect(l, sw, C.deep, (on ? 0.8 : 0.35) * fade, { radius: 6 });
            rect(l, { l: x + (on ? 14 : 2), t: sw.t + 2, w: 8, h: 8 }, on ? C.edit : C.deep, fade, { radius: 4 });
            hit({ l: sw.l - 2, t: tag.t, w: 28, h: TAG }, 'pointer', press(() => f.toggle(c.id)));
            const a = lay.anchor, h2 = BADGE / 2;
            const at = docked ? { x: r.l, y: r.t } : {
                x: a === 'center' ? r.l + r.w / 2 : a[1] === 'l' ? r.l : r.l + r.w, y: a === 'center' ? r.t + r.h / 2 : a[0] === 't' ? r.t : r.t + r.h,
            };
            const badge = { l: at.x - h2, t: at.y - h2, w: BADGE, h: BADGE };
            rect(l, badge, C.edit, fade, { radius: h2 });
            text(l, badge.l, badge.t, BADGE, docked ? '⛓' : GLYPH[a], 14, { ...ink, bold: true, w: BADGE, center: true });
            hit(badge, 'pointer', press(() => (docked ? f.undock(c.id) : f.cycleAnchor(c.id))));
        }

        publish('overlay.edit', () => {
            if (!editing.value) return null;
            hits.length = 0;
            const k = scale.value;
            const under = emptyLayer(), content = emptyLayer(), over = emptyLayer(), top = emptyLayer();
            guides(under);
            for (const c of f.visible.value) {
                const r = rects.value[c.id];
                add(content, boxes.value[c.id].layer, r.l, r.t, k, f.layoutFor(c.id).enabled ? 1 : 0.35);
                chrome(over, c);
            }
            for (const g of drag.value?.guides ?? []) {
                top.paths.push({ d: line(g.x1 * k, g.y1 * k, g.x2 * k, g.y2 * k), color: C.accent, alpha: 1, width: g.centre ? 2 : 1.5 });
            }
            const gh = f.ghost.value;
            if (gh) {
                const from = f.components.value.find(c => c.id === f.tdrag.value?.from);
                const s: TileStyle = { ...(from ? styleOf(from) : { textPx: 12, highlight: settings.value.general }), px: gh.px, dim: 100 };
                const l = emptyLayer();
                let x = 0, y = 0;
                for (const t of gh.col ?? gh.tiles) {
                    const r = drawTile(l, t, gh.col && gh.flook ? labelOf(t, gh.flook, true) : t.label, x, y, s);
                    if (gh.col) y += r.h + 4; else x += r.w + 6;
                }
                add(top, l, gh.l, gh.t, k, 0.85);
            }
            return { layers: [under, content, over, top], hotkey: f.state.value?.hotkey ?? '', members: f.panelOpen.value };
        }, { every: 0 });

        publish('overlay.members', () => (f.panelOpen.value ? memberRows(liveParty.value, ownerCharacterName.value).map(m => ({
            name: m.name + (m.isSelf ? '（自身）' : ''), id: m.name,
            cells: MEMBER_COLS.map(key => ({
                on: storedMember(settings.value.members, m.name)[key], disabled: memberCellDisabled(settings.value.members, m.name, key, m.isSelf, settings.value.ccParty.withSelf),
            })),
        })) : []), { active: () => editing.value });

        const cursor = ref('');
        publish('overlay.cursor', () => cursor.value, { every: 0, active: () => editing.value });
        const event = (x: number, y: number, button: number, altKey: boolean) => ({
            clientX: x, clientY: y, button, altKey, pointerId: 1, preventDefault() {}, stopPropagation() {},
        }) as unknown as PointerEvent;
        const at = (x: number, y: number) => hits.findLast(h => inside(h.r, x, y));
        let held = false;
        onActions('overlay', {
            down: ([x, y, button]: number[]) => { held = true; at(x, y)?.down(event(x, y, button, false)); },
            move: ([x, y, alt]: number[]) => {
                const e = event(x, y, 0, alt === 1);
                if (held && drag.value) f.frameMove(e);
                else if (held) f.moveTile(e);
                cursor.value = held && (drag.value || f.tdrag.value) ? (drag.value?.side ? 'ew-resize' : 'grabbing') : at(x, y)?.cursor ?? '';
            },
            up: ([x, y]: number[]) => {
                held = false;
                const e = event(x, y, 0, false);
                if (drag.value) f.frameUp(e); else f.endTile(e);
            },
            cancel: () => { held = false; f.frameCancel(); f.cancelTile(); },
            lock: () => f.lock(),
            reset: () => f.reset(),
            members: () => { f.panelOpen.value = !f.panelOpen.value; },
            member: ([name, i]: [string, string]) => {
                const key = MEMBER_COLS[+i];
                void emitDesktop(OV.setMember, { name, key, value: !storedMember(settings.value.members, name)[key] });
            },
        });
    });
}
