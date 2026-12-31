// The least that useOverlayFrames needs around it: bare elements to point at, with fixed sizes.
import { defineComponent, h, reactive, watch } from 'vue';
import type { Side } from './layoutDrag';
import { textPxOf } from './sectionView';
import { useOverlayFrames } from './useOverlayFrames';

export const FRAME_H = 100;
/** The window; tests resize it by writing here. */
export const stageSize = reactive({ w: 1280, h: 720 });

export const TestStage = defineComponent(() => {
    const drawn = reactive(new Set<string>());
    // Every tile box is empty, so a drop inside a frame lands at the end.
    const f = useOverlayFrames({
        size: stageSize, height: id => (drawn.has(id) ? FRAME_H : undefined),
        tileRects: id => f.views.value[id].tiles.map(t => ({ key: t.key, r: { l: 0, t: 0, w: 0, h: 0 } })),
    });
    watch(f.visible, v => v.forEach(c => drawn.add(c.id)), { immediate: true, flush: 'post' });

    type Comp = (typeof f.visible.value)[number];
    const tiles = (c: Comp) => {
        const lifted = f.liftedIn(c);
        const tile = (t: { key: string } | null) => t && !lifted.includes(t.key)
            && h('i', { 'data-tile-key': t.key, onPointerdown: (e: PointerEvent) => f.editing.value && f.tileDown(c.section!, t.key, e) });
        const rows = f.grids.value[c.id];
        return rows ? rows.map(r => h('div', { 'data-member-row': r.name }, r.cells.map(tile))) : f.flowTiles(c).map(tile);
    };
    const button = (name: string, onClick: () => void) =>
        h('button', { [`data-${name}`]: '', onClick, onPointerdown: (e: Event) => e.stopPropagation() });
    const handle = (c: Comp, side: Side) =>
        h('i', { 'data-handle': side, onPointerdown: (e: PointerEvent) => { e.stopPropagation(); f.start(c.id, e, side); } });
    const chrome = (c: Comp) => [
        f.hostOf(c.id) ? button('undock', () => f.undock(c.id)) : button('anchor-badge', () => f.cycleAnchor(c.id)),
        f.isPulled(c) && button('back', () => f.recallFrame(c)), button('toggle', () => f.toggle(c.id)),
        handle(c, 'left'), handle(c, 'right'),
    ];
    const frame = (c: Comp) => {
        const r = f.rects.value[c.id];
        return h('div', {
            key: c.id, 'data-component': c.id, 'data-sample': f.useSample(c), 'data-title': c.section && f.titleOf(c),
            'data-text-px': textPxOf(f.settings.value, c, f.layouts.value), 'data-insert': f.insertIn(c),
            class: { 'dock-target': f.drag.value?.dock === c.id }, style: { left: `${r.l}px`, top: `${r.t}px`, width: `${r.w}px` },
            onPointerdown: (e: PointerEvent) => { if (f.editing.value) f.start(c.id, e); },
            onPointermove: f.frameMove, onPointerup: f.frameUp, onPointercancel: f.frameCancel,
        }, [c.section && tiles(c), f.editing.value && chrome(c)]);
    };
    return () => h('div', { class: 'stage', onPointermove: f.moveTile, onPointerup: f.endTile, onPointercancel: f.cancelTile }, [
        f.visible.value.map(frame),
        f.editing.value && [button('lock', f.lock), button('reset', f.reset), button('members', () => { f.panelOpen.value = !f.panelOpen.value; })],
        f.panelOpen.value && h('div', { 'data-member-panel': '' }),
        f.drag.value && !f.drag.value.side && h('div', { 'data-grid': '' }),
        f.drag.value?.guides.map(() => h('i', { 'data-guide': '' })),
        f.ghost.value && h('div', { 'data-ghost': '' }, f.ghost.value.col?.map(() => h('i', { 'data-ghost-row': '' }))),
    ]);
});
