// What the overlay draws and how its frames are dragged.
import { computed, ref, watch } from 'vue';
import { emitDesktop } from '@/lib/desktopBridge';
import { componentsOf, layoutOf, type ComponentDef } from '@/lib/overlayComponents';
import type { Rect, Size } from '@/lib/overlayLayout';
import { offsetsFor, unclampedRect } from '@/lib/overlayLayout';
import { OV, type Anchor, type ComponentId } from '@/lib/overlayProtocol';
import { iconPx, unitId, type SectionId } from '@/lib/overlaySections';
import type { FieldView } from '@/lib/fieldMarks';
import type { TileVM } from '@/lib/overlayTiles';
import { useOverlayData } from './useOverlayData';
import { useLayoutDrag } from './layoutDrag';
import { usePendingLayouts } from './pendingLayouts';
import { dropSpot, useTileDrag, type TileDragCtx } from './tileDrag';
import { frameOfKey, planPlace, planTakeOut, type LayoutOp, type PlaceTarget } from '@/lib/overlayGroups';
import { sampleAlerts, sampleDps, sampleField, sampleMemberTiles, sampleTiles } from './sampleData';
import {
    frameLook, frameTitle, gateOpen, inOrder, itemEnabled, itemName, labelOf, sectionOf, sectionOrder,
    tilesFor,
} from './sectionView';
import { buildMemberGrid, type GridRow } from '@/lib/memberGrid';
import { memberClassOf, miscLayouts } from '@/lib/overlayFrames';

const ANCHOR_CYCLE: Anchor[] = ['tl', 'tr', 'br', 'bl', 'center'];

/** What only the drawing side can measure; positions in stage units. */
export interface StageDom {
    /** The window, before the scale setting. Reactive. */
    readonly size: Size;
    /** The height a frame was drawn with; reactive. */
    height(id: ComponentId): number | undefined;
    /** The first tile of each key drawn in a frame. */
    tileRects(id: ComponentId): { key: string; r: Rect }[];
    capture?(e: PointerEvent): void;
}

export function useOverlayFrames(dom: StageDom) {
    const data = useOverlayData();
    const { settings, state } = data;
    const { layouts: stored, save, remove: removeLayout } = usePendingLayouts(() => state.value?.layout);
    const layouts = computed(() => ({ ...stored.value, ...miscLayouts(settings.value, stored.value) }));
    const components = computed(() => componentsOf(settings.value, layouts.value, itemName));
    const ids = computed(() => components.value.map(c => c.id));
    const layoutFor = (id: ComponentId) => layoutOf(id, layouts.value);

    const scale = computed(() => settings.value.scale / 100);
    // Geometry works in pre-scale units: the stage is scaled up, so it sees a smaller window.
    const viewport = computed<Size>(() => ({ w: dom.size.w / scale.value, h: dom.size.h / scale.value }));

    const editing = computed(() => state.value?.locked === false);
    const panelOpen = ref(false);
    watch(editing, e => { if (!e) panelOpen.value = false; });
    // A hidden component takes no room, so the one docked under it moves up.
    const heightOf = (id: ComponentId) => (visibleIds.value.has(id) ? dom.height(id) ?? 0 : 0);

    const { drag, rects, hostOf, start, move, end, cancel, undock, free } = useLayoutDrag({
        ids, viewport, scale, layoutOf: layoutFor, heightOf, save,
    });

    // ---- What each frame draws ----
    const isPulled = (c: ComponentDef) => c.kind === 'unit' || c.kind === 'group';
    const membersOf = (c: ComponentDef): string[] => (c.kind === 'unit' ? [c.key!] : c.keys ?? []);
    const detached = computed(() => {
        const out = new Map<SectionId, Set<string>>();
        for (const c of components.value) {
            if (!isPulled(c)) continue;
            const set = out.get(c.section!) ?? new Set();
            for (const k of membersOf(c)) set.add(k);
            out.set(c.section!, set);
        }
        return out;
    });
    const orderOf = (sec: SectionId) => sectionOrder(settings.value, sec, layoutFor(sec).order);
    const keysOf = (c: ComponentDef): string[] => (isPulled(c) ? membersOf(c)
        : orderOf(c.section!).filter(k => !detached.value.get(c.section!)?.has(k)));

    const samples = { dps: sampleDps(), alerts: sampleAlerts(), field: sampleField() };
    interface FrameView { tiles: TileVM[]; live: boolean }
    // By-member party and cooldown frames are drawn as a grid, in the layout editor too.
    const isGridFrame = (c: ComponentDef) => {
        const look = c.section && frameLook(settings.value, c, layouts.value);
        return !!look && look.arrange === 'byMember' && (c.section === 'ccParty' || c.section === 'cooldown');
    };
    const views = computed(() => {
        const out: Record<ComponentId, FrameView> = {};
        for (const c of components.value) {
            if (c.kind === 'dps') out[c.id] = { tiles: [], live: data.dps.value.rows.length > 0 };
            else if (c.kind === 'alerts') out[c.id] = { tiles: [], live: data.alerts.value.length > 0 };
            else if (c.kind === 'rocks') out[c.id] = { tiles: [], live: data.field.value.rocks.length > 0 || !!data.field.value.soon };
            else if (c.kind === 'orbs') out[c.id] = { tiles: [], live: data.field.value.orbs.length > 0 };
            else {
                const keys = keysOf(c);
                const live = tilesFor(data.tiles.value[c.section!], keys);
                out[c.id] = live.length || !editing.value
                    ? { tiles: live, live: live.length > 0 }
                    : { tiles: sampleFor(c, keys), live: false };
            }
        }
        return out;
    });
    const sampleFor = (c: ComponentDef, keys: string[]): TileVM[] => {
        const sec = sectionOf(settings.value, c.section!);
        return isGridFrame(c) ? sampleMemberTiles(sec, keys) : inOrder(sampleTiles(sec, keys), keys);
    };
    const useSample = (c: ComponentDef) => editing.value && !views.value[c.id].live;

    const shownLocked = (c: ComponentDef): boolean => {
        if (data.replaying.value) return false;
        const gate = { bossAlive: data.bossAlive.value, inDungeon: data.inDungeon.value };
        if (c.kind === 'dps') return data.bossPresent.value && views.value[c.id].live;
        if (!c.section) return views.value[c.id].live;
        return gateOpen(c.section!, gate) && views.value[c.id].live;
    };
    const merged = (c: ComponentDef) => c.section === 'ccSelf' && !!settings.value.ccParty.withSelf;
    const visible = computed(() => components.value.filter(c => !merged(c) && (editing.value
        ? !isPulled(c) || membersOf(c).some(k => itemEnabled(settings.value, c.section!, k))
        : layoutFor(c.id).enabled && shownLocked(c))));
    const visibleIds = computed(() => new Set(visible.value.map(c => c.id)));

    // ---- Tile drags ----
    const frameOf = (sec: SectionId, key: string): ComponentId => frameOfKey(sec, key, layouts.value);
    const compOf = (id: ComponentId) => components.value.find(c => c.id === id);

    // A frame docked under a removed one moves to its heir, else is freed where it stands.
    function dropFrame(id: ComponentId, heir?: ComponentId) {
        for (const o of ids.value) {
            if (o === id || hostOf(o) !== id) continue;
            save(o, heir ? { ...layoutFor(o), dock: heir } : free(o, rects.value[o]));
        }
        removeLayout(id);
    }
    function apply(ops: LayoutOp[]) {
        for (const op of ops) {
            if ('save' in op) save(op.save, op.layout);
            else dropFrame(op.remove, op.heir);
        }
    }
    function place(sec: SectionId, keys: string[], from: ComponentId, target: PlaceTarget | { at: { l: number; t: number } }) {
        let t: PlaceTarget;
        if ('at' in target) {
            // Lifting every member of a group moves that group, so it keeps its own width.
            const members = compOf(from)?.kind === 'group' ? membersOf(compOf(from)!) : [];
            const whole = keys.length > 1 && members.length === keys.length && keys.every(k => members.includes(k));
            const id = whole ? from : unitId(sec, keys[0]);
            const lay = layoutFor(id);
            const h = dom.height(id) ?? iconPx(sectionOf(settings.value, sec).look) + 18;
            t = { free: free(id, { l: target.at.l, t: target.at.t, w: lay.width, h }) };
        } else t = target;
        const keysOfSec = sectionOrder(settings.value, sec, undefined);
        apply(planPlace({ sec, layouts: layouts.value, layoutOf: layoutFor, keys: keysOfSec, sectionOrder: orderOf(sec) }, keys, from, t));
    }
    /** 「↩ 收回」 on a unit or group: every item back into the section frame. */
    function recallFrame(c: ComponentDef) {
        const keysOfSec = sectionOrder(settings.value, c.section!, undefined);
        apply(planTakeOut({ sec: c.section!, layouts: layouts.value, layoutOf: layoutFor, keys: keysOfSec }, membersOf(c), c.id));
    }

    const tileCtx: TileDragCtx = {
        // 雜項 frames stay apart, so none takes a tile.
        framesOf: sec => sec === 'misc' ? [] : components.value.filter(c => c.section === sec && visibleIds.value.has(c.id)).map(c => c.id),
        frameRect: id => (visibleIds.value.has(id) ? rects.value[id] : null),
        keysIn: id => { const c = compOf(id); return c ? (c.kind === 'section' ? orderOf(c.section!) : membersOf(c)) : []; },
        tileRects: dom.tileRects,
        frameOfKey: frameOf,
        originOf: (sec, key) => {
            const r = dom.tileRects(frameOf(sec, key)).find(t => t.key === key)?.r;
            return r ? { l: r.l, t: r.t } : null;
        },
        columnsOf: id => { const c = compOf(id); return c && grids.value[id] ? (k => memberClassOf(c.section!, k)) : null; },
        viewport, scale, place,
    };
    const { tdrag, startTile, moveTile, endTile, cancelTile } = useTileDrag(tileCtx);
    // A unit or group frame dragged over another frame of its section shows the bar there and merges on release.
    const frameSpot = ref<{ frame: ComponentId; display: number } | null>(null);
    watch(editing, e => { if (!e) { cancel(); cancelTile(); frameSpot.value = null; } });

    function tileDown(sec: SectionId, key: string, e: PointerEvent) {
        if (e.button !== 0) return;
        // The frame under the tile must not start a frame drag.
        e.stopPropagation();
        e.preventDefault?.();
        dom.capture?.(e);
        startTile(sec, key, e);
    }

    const pulledDrag = () => {
        const d = drag.value;
        const c = d && d.moved && !d.side ? compOf(d.id) : undefined;
        return c && isPulled(c) ? c : null;
    };
    const spotAt = (c: ComponentDef, e: PointerEvent) =>
        dropSpot(tileCtx, c.section!, membersOf(c), { x: e.clientX / scale.value, y: e.clientY / scale.value }, c.id);
    function frameMove(e: PointerEvent) {
        move(e);
        const c = pulledDrag();
        const s = c && spotAt(c, e);
        frameSpot.value = s?.frame ? { frame: s.frame, display: s.display } : null;
    }
    function frameUp(e: PointerEvent) {
        const c = pulledDrag();
        frameSpot.value = null;
        const s = c && spotAt(c, e);
        if (c && s?.frame) {
            cancel();
            place(c.section!, membersOf(c), c.id, { frame: s.frame, index: s.index });
            return;
        }
        end(e);
    }
    function frameCancel() { cancel(); frameSpot.value = null; }

    const liftedIn = (c: ComponentDef) => (tdrag.value?.moved && tdrag.value.section === c.section ? tdrag.value.keys : []);
    const insertIn = (c: ComponentDef): number | null => {
        const t = tdrag.value;
        if (t?.moved) return t.over === c.id ? t.insertAt : null;
        const u = frameSpot.value;
        return u && u.frame === c.id ? u.display : null;
    };
    const ghost = computed(() => {
        const t = tdrag.value;
        if (!t?.moved) return null;
        const tiles = (views.value[t.from]?.tiles ?? []).filter(x => t.keys.includes(x.key));
        const look = sectionOf(settings.value, t.section).look;
        // A column lifted from a grid is ghosted as a strip: one tile per row of that grid.
        const rows = grids.value[t.from];
        const col = rows ? rows.map(r => r.cells.find(x => x && t.keys.includes(x.key))).filter((x): x is TileVM => !!x) : null;
        const fl = compOf(t.from) && lookOf(compOf(t.from)!);
        return { l: t.l, t: t.t, tiles, col, flook: fl, px: iconPx(look), dim: 'dim' in look ? look.dim : 100 };
    });

    // ---- Frame chrome ----
    function cycleAnchor(id: ComponentId) {
        const lay = layoutFor(id);
        const r = unclampedRect(lay, heightOf(id), viewport.value);
        const next = ANCHOR_CYCLE[(ANCHOR_CYCLE.indexOf(lay.anchor) + 1) % ANCHOR_CYCLE.length];
        const o = offsetsFor(r, next, viewport.value);
        save(id, { ...lay, anchor: next, x: o.x, y: o.y });
    }
    function toggle(id: ComponentId) {
        const lay = layoutFor(id);
        save(id, { ...lay, enabled: !lay.enabled });
    }
    /** Every frame back to its default place; units merge back into their sections. */
    function reset() {
        const misc = miscLayouts(settings.value, {});
        for (const c of components.value) {
            if (misc[c.id]) save(c.id, { ...layoutFor(c.id), dock: '', ...misc[c.id], enabled: layoutFor(c.id).enabled });
            else if (isPulled(c)) removeLayout(c.id);
            else save(c.id, { ...c.defaultLayout, enabled: layoutFor(c.id).enabled });
        }
    }
    function lock() { void emitDesktop(OV.setLocked, { locked: true }); }

    const titleOf = (c: ComponentDef): string => frameTitle(settings.value, c, layouts.value);
    const lookOf = (c: ComponentDef) => frameLook(settings.value, c, layouts.value);
    // Built once per render for every frame that draws a member grid.
    const grids = computed(() => {
        const out: Record<ComponentId, GridRow[]> = {};
        for (const c of components.value) {
            if (!isGridFrame(c)) continue;
            const look = lookOf(c)!;
            // Editing keeps every class in its own screen column so the drop bar matches the classes.
            out[c.id] = buildMemberGrid(views.value[c.id].tiles, keysOf(c), k => memberClassOf(c.section!, k), editing.value ? 'keep' : look.gap);
        }
        return out;
    });
    // Flow tiles carry the label their frame's look asks for.
    const flowTiles = (c: ComponentDef) => {
        const look = lookOf(c);
        return views.value[c.id].tiles.map(t => ({ ...t, label: labelOf(t, look, false) }));
    };
    const dpsVm = (c: ComponentDef) => (useSample(c) ? samples.dps : data.dps.value);
    const alertItems = (c: ComponentDef) => (useSample(c) ? samples.alerts : data.alerts.value);

    const fieldVm = (c: ComponentDef): FieldView => {
        const v = useSample(c) ? samples.field : data.field.value;
        return c.kind === 'rocks' ? { ...v, orbs: [] } : { rocks: [], orbs: v.orbs };
    };

    const editorComps = computed(() => ids.value.map(id => ({
        id, enabled: layoutFor(id).enabled, anchor: layoutFor(id).anchor, rect: rects.value[id], docked: !!hostOf(id),
    })));

    return {
        settings, state, layouts, components, scale, viewport, editing, panelOpen, drag, rects, hostOf, start, undock,
        views, visible, tdrag, moveTile, endTile, cancelTile, tileDown, frameMove, frameUp, frameCancel, liftedIn, insertIn, ghost,
        recallFrame, cycleAnchor, toggle, reset, lock, titleOf, lookOf, grids, flowTiles, dpsVm, alertItems, fieldVm, editorComps,
        isPulled, useSample, layoutFor,
    };
}
