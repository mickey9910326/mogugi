<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { Rect } from '@/lib/overlayLayout';
import { bgOf, fontPxOf, frameName, labelOf, padOf, textPxOf, tileLook } from './sectionView';
import { useOverlayFrames } from './useOverlayFrames';
import ComponentFrame from './ComponentFrame.vue';
import HugPanel from './HugPanel.vue';
import LayoutEditor from './LayoutEditor.vue';
import DpsOverlay from './DpsOverlay.vue';
import TileGroup from './TileGroup.vue';
import MemberGrid from './MemberGrid.vue';
import Tile from './Tile.vue';
import AlertsOverlay from './AlertsOverlay.vue';
import MemberPanel from './MemberPanel.vue';

const root = ref<HTMLElement | null>(null);
const raw = reactive({ w: window.innerWidth, h: window.innerHeight });
let ro: ResizeObserver | undefined;
function measureViewport() {
    const el = root.value;
    if (!el) return;
    raw.w = el.clientWidth || window.innerWidth;
    raw.h = el.clientHeight || window.innerHeight;
}
onMounted(() => {
    measureViewport();
    if (root.value && typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(measureViewport);
        ro.observe(root.value);
    }
});
onBeforeUnmount(() => ro?.disconnect());

const heights = reactive<Record<string, number>>({});
const stageRect = (el: Element): Rect => {
    const r = el.getBoundingClientRect();
    const s = scale.value;
    return { l: r.left / s, t: r.top / s, w: r.width / s, h: r.height / s };
};
const {
    settings, state, layouts, scale, viewport, editing, panelOpen, drag, rects, hostOf, start, undock,
    visible, moveTile, endTile, cancelTile, tileDown, frameMove, frameUp, frameCancel, liftedIn, insertIn, ghost,
    recallFrame, cycleAnchor, toggle, reset, lock, titleOf, lookOf, grids, flowTiles, dpsVm, alertItems, editorComps,
    isPulled, useSample, layoutFor,
} = useOverlayFrames({
    size: raw,
    height: id => heights[id],
    tileRects: id => Array.from(root.value?.querySelectorAll<HTMLElement>(`[data-component="${id}"] [data-tile-key]`) ?? [])
        .map(el => ({ key: el.dataset.tileKey!, r: stageRect(el) })),
    capture: e => {
        try { root.value?.setPointerCapture?.(e.pointerId); } catch { /* the drag still works without capture */ }
    },
});

const stageStyle = computed(() => ({
    width: viewport.value.w + 'px',
    height: viewport.value.h + 'px',
    transform: `scale(${scale.value})`,
    '--ov-inv': String(1 / scale.value),
    '--hl-warn': settings.value.general.warn,
    '--hl-gone': settings.value.general.gone,
    '--hl-ok': settings.value.general.ok,
}));
</script>

<template>
  <div
    ref="root" class="ov-root" :class="{ unlocked: editing }"
    @pointermove="moveTile" @pointerup="endTile" @pointercancel="cancelTile"
  >
    <div class="ov-stage" :style="stageStyle">
      <LayoutEditor
        :active="editing" :viewport="viewport" :scale="scale" :comps="editorComps"
        :drag-id="drag?.id ?? null" :drag-moving="!!drag && !drag.side" :cell="drag?.cell ?? null"
        :guides="drag?.guides ?? []" :hotkey="state?.hotkey ?? ''"
        @lock="lock" @reset="reset" @members="panelOpen = !panelOpen"
      >
        <ComponentFrame
          v-for="c in visible" :key="c.id"
          :id="c.id" :name="frameName(settings, c, layouts)"
          :left="rects[c.id].l" :top="rects[c.id].t" :width="rects[c.id].w"
          :anchor="layoutFor(c.id).anchor" :enabled="layoutFor(c.id).enabled"
          :bg="c.section ? 'transparent' : bgOf(settings, c, layouts)" :font-px="fontPxOf(settings, c)" :text-px="textPxOf(settings, c, layouts)"
          :editing="editing" :sample="useSample(c)" :back="isPulled(c)"
          :clamped="rects[c.id].clamped" :dragging="drag?.id === c.id"
          :docked="!!hostOf(c.id)" :dock-target="drag?.dock === c.id"
          @down="(e, side) => start(c.id, e, side)" @move="frameMove" @up="frameUp" @cancel="frameCancel"
          @anchor="cycleAnchor(c.id)" @undock="undock(c.id)" @toggle="toggle(c.id)" @height="h => (heights[c.id] = h)"
          @back="recallFrame(c)"
        >
          <DpsOverlay v-if="c.kind === 'dps'" :vm="dpsVm(c)" :look="settings.dpsLook" :rows-max="layoutFor(c.id).maxRows" />
          <AlertsOverlay
            v-else-if="c.kind === 'alerts'" :items="alertItems(c)" :settings="settings.alerts"
            :anchor="layoutFor('alerts').anchor" :max-rows="layoutFor('alerts').maxRows"
          />
          <HugPanel v-else :bg="bgOf(settings, c, layouts)" :pad="padOf(settings, c, layouts)">
            <div v-if="titleOf(c)" class="ov-title" data-title>{{ titleOf(c) }}</div>
            <MemberGrid
              v-if="grids[c.id]" :rows="grids[c.id]" v-bind="tileLook(settings, c, layouts)"
              :look="lookOf(c)" :editing="editing" :lifted="liftedIn(c)" :insert-at="insertIn(c)"
              @tile-down="(key, e) => tileDown(c.section!, key, e)"
            />
            <TileGroup
              v-else :tiles="flowTiles(c)" v-bind="tileLook(settings, c, layouts)" :editing="editing"
              :lifted="liftedIn(c)" :insert-at="insertIn(c)"
              @tile-down="(key, e) => tileDown(c.section!, key, e)"
            />
          </HugPanel>
        </ComponentFrame>
      </LayoutEditor>
      <MemberPanel v-if="panelOpen && editing" :members="settings.members" />
      <div v-if="ghost" class="ov-ghost" data-ghost :style="{ left: ghost.l + 'px', top: ghost.t + 'px' }">
        <div v-if="ghost.col && ghost.flook" class="ov-ghost-col">
          <Tile
            v-for="x in ghost.col" :key="x.holderId" :tile="x" :px="ghost.px" :dim="100" :editing="false"
            :label="labelOf(x, ghost.flook, true)"
          />
        </div>
        <TileGroup v-else :tiles="ghost.tiles" :px="ghost.px" :dim="100" :editing="false" :lifted="null" :insert-at="null" />
      </div>
    </div>
  </div>
</template>
