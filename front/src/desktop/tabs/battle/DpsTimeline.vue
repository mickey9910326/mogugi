<script lang="ts">
import { ref as sharedRef } from 'vue';

// One ＋ popover open at a time across components.
const openPlus = sharedRef<{ owner: symbol; group: 'boss' | 'self'; strip: boolean } | null>(null);
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { EntityActor } from '@/eventActor';
import { timeRangeMin, timeRangeMax } from '@/store';
import { type DpsEntity } from '@/lib/effectTimeline';
import { readTokens } from '../../theme/readTokens';
import { chartView } from './chartView';
import EChart from '../../charts/EChart.vue';
import { dpsTimelineOption, ICON_LEFT, ICON_W, PLUS_H, PLUS_LEFT, PLUS_W, TIMELINE_TOKENS } from '../../charts/dpsTimelineOption';
import { ccDropKey, ccIconDnd } from './ccGroupActions';
import CcIconGrid from './CcIconGrid.vue';
import CoverageStrip from './CoverageStrip.vue';
import BreakDefenseBox from './BreakDefenseBox.vue';
import CcTip from './CcTip.vue';
import DTooltip from '../../ui/DTooltip.vue';
import DIconButton from '../../ui/DIconButton.vue';
import { HELP, useDpsTimeline } from './useDpsTimeline';

// Collapsing hides the plot and lanes but keeps the coverage strip; kept for this session.
const collapsed = chartView.collapsed;

function toggleCollapsed() {
    collapsed.value = !collapsed.value;
    openPlus.value = null;
}

const props = defineProps<{
    // Damage per player, not narrowed by the zoom range (zoom is a view over the whole fight).
    entities: DpsEntity[];
    target: EntityActor | null;
    partyActors: EntityActor[];
}>();

const chart = ref<{ resetZoom(): void; snapshot(width: number): string | null }>();
defineExpose({ snapshot: (width: number) => chart.value?.snapshot(width) ?? null });
const {
    input, groups, values, rebuildKey, seenBoss, seenSelf, height, tops, laneHits, onLaneMenu, onLegend, onZoom, candidatesOf, addCc,
} = useDpsTimeline(props);
const option = computed(() => (input.value ? dpsTimelineOption({ ...input.value, tokens: readTokens(TIMELINE_TOKENS) }) : {}));
// A range cleared elsewhere (e.g. the filter bar) resets the chart view; EChart does not echo it back.
watch([timeRangeMin, timeRangeMax], ([lo, hi]) => { if (lo === null && hi === null) chart.value?.resetZoom(); });
// ＋ popover: seen-but-untracked CCs of one group.
const uid = Symbol('dpsTimeline');
const plusFor = computed(() => (openPlus.value?.owner === uid ? openPlus.value.group : null));
const candidates = computed(() => (plusFor.value ? candidatesOf(plusFor.value) : []));
function pickCc(id: number) {
    if (plusFor.value) addCc(plusFor.value, id, openPlus.value?.strip === true);
    openPlus.value = null;
}
const TITLES = { boss: 'BOSS 身上出現過', self: '自身出現過' } as const;
// Fixed to the viewport (teleported), so the chart's clipping never hides it.
const GAP = 2;
const EDGE = 4;
const anchor = ref<HTMLElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const pos = ref({ left: 0, top: 0 });
async function place() {
    await nextTick();
    if (!anchor.value || !pop.value) return;
    const a = anchor.value.getBoundingClientRect();
    const p = pop.value.getBoundingClientRect();
    let top = a.bottom + GAP;
    if (top + p.height > window.innerHeight - EDGE) top = Math.max(EDGE, a.top - p.height - GAP);
    pos.value = { left: Math.max(EDGE, Math.min(a.left, window.innerWidth - p.width - EDGE)), top };
}
// Scroll events a click causes (focus scrolling) arrive before the next frame's callbacks.
let armed = false;
let armFrame = 0;
function togglePlus(e: MouseEvent, group: 'boss' | 'self', strip = false) {
    if (plusFor.value === group && openPlus.value?.strip === strip) { openPlus.value = null; return; }
    anchor.value = e.currentTarget as HTMLElement;
    openPlus.value = { owner: uid, group, strip };
    armed = false;
    cancelAnimationFrame(armFrame);
    armFrame = requestAnimationFrame(() => { armed = true; });
    place();
}
function onPointerDown(e: Event) {
    if (plusFor.value === null) return;
    const t = e.target as Element | null;
    if (t && (pop.value?.contains(t) || t.closest?.('.plus-btn, .strip-plus'))) return;
    openPlus.value = null;
}
// Capture phase so Esc closes the popover before a dialog underneath sees it.
function onKey(e: KeyboardEvent) {
    if (plusFor.value !== null && e.key === 'Escape') {
        e.stopPropagation();
        openPlus.value = null;
    }
}
// The popover is fixed to the viewport, so any scroll or resize would strand it.
function closePlus() { openPlus.value = null; }
function onScroll(e: Event) {
    if (plusFor.value === null || !armed) return;
    if (e.target instanceof Node && pop.value?.contains(e.target)) return;
    openPlus.value = null;
}
onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closePlus);
});
onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    cancelAnimationFrame(armFrame);
    window.removeEventListener('resize', closePlus);
    if (openPlus.value?.owner === uid) openPlus.value = null;
});
</script>

<template>
  <div v-if="entities.length > 0" class="dps-timeline" :class="{ collapsed }">
    <slot name="header" />
    <div class="body">
      <DIconButton
        class="collapse"
        data-collapse
        data-html2canvas-ignore
        :icon="collapsed ? 'mdi-chevron-right' : 'mdi-chevron-down'"
        :title="collapsed ? '展開圖表' : '收合圖表'"
        @click="toggleCollapsed"
      />
      <i
        v-if="!collapsed"
        class="mdi mdi-help-circle-outline help"
        data-chart-help
        data-html2canvas-ignore
        :title="HELP"
      />
      <div v-if="collapsed" class="collapsed-title">DPS 與狀態時間軸（已收合）</div>
      <EChart v-else ref="chart" :option="option" :rebuild-key="rebuildKey" :height="height" @zoom="onZoom" @legend="onLegend" />
      <template v-if="!collapsed">
        <DTooltip
          v-for="l in laneHits"
          :key="l.key"
          bare
          placement="right"
          class="lane-hit"
          :class="{ drop: ccDropKey === l.key }"
          data-html2canvas-ignore
          :data-lane-cc="l.id"
          :data-lane-group="l.group"
          draggable="true"
          :style="{ top: `${l.top}px`, left: `${ICON_LEFT}px`, width: `${ICON_W}px`, height: `${ICON_W}px` }"
          @contextmenu="onLaneMenu(l.group, l.id, $event)"
          v-on="ccIconDnd(l.group, l.id, false)"
        >
          <template #content><CcTip :cc-id="l.id" :summary="values[l.group].get(l.id)" hint="右鍵選單，拖曳排序" /></template>
        </DTooltip>
        <template v-for="g in (['boss', 'self'] as const)" :key="g">
          <button
            v-if="(g === 'boss' ? seenBoss : seenSelf) !== null"
            type="button"
            class="plus-btn"
            data-html2canvas-ignore
            :data-plus="g"
            :title="g === 'boss' ? '加入 BOSS 追蹤 CC' : '加入自身追蹤 CC'"
            aria-haspopup="true"
            :aria-expanded="plusFor === g && !openPlus?.strip"
            :style="{ top: `${tops[g]}px`, left: `${PLUS_LEFT}px`, width: `${PLUS_W}px`, height: `${PLUS_H}px` }"
            @click.stop="togglePlus($event, g)"
          >＋</button>
        </template>
      </template>
    <Teleport to="body">
      <div
        v-if="plusFor !== null"
        :ref="(el: unknown) => (pop = el as HTMLElement | null)"
        class="cc-pop"
        data-html2canvas-ignore
        :style="{ position: 'fixed', left: `${pos.left}px`, top: `${pos.top}px` }"
        @click.stop
      >
        <div class="pop-title">{{ TITLES[plusFor] }}{{ openPlus?.strip ? '（僅覆蓋率）' : '' }}</div>
        <CcIconGrid :ids="candidates" empty-text="沒有可加入的 CC" @pick="pickCc" />
      </div>
    </Teleport>
      <CoverageStrip :groups="groups" :open-group="openPlus?.owner === uid && openPlus.strip ? openPlus.group : null" @plus="(g, e) => togglePlus(e, g, true)">
        <template v-if="target" #side><BreakDefenseBox :values="values.boss" /></template>
      </CoverageStrip>
    </div>
  </div>
</template>

<style scoped>
.dps-timeline {
  margin-bottom: 0;
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  background: var(--c-surface);
  overflow: hidden;
}
/* The body is the chevron's anchor, so a header slot above never sits under it. */
.body { position: relative; }
/* Leading chevron like a player row; the collapsed title sits where the chart title does (LEFT 50 + 5 padding). */
.collapse { position: absolute; top: 0; left: 8px; z-index: 1; }
.collapsed-title { padding: var(--space-2) var(--space-4) var(--space-2) 55px; color: var(--c-text-dim); font-size: var(--fs-sm); }
/* Over the chart canvas, left of the group labels; positions come from plusTops(). */
.plus-btn {
  position: absolute; z-index: 1; padding: 0; line-height: 1; font-size: var(--fs-xs);
  display: inline-flex; align-items: center; justify-content: center;
  border: 1px dashed var(--c-line); border-radius: var(--radius);
  background: var(--c-surface); color: var(--c-text-dim); cursor: pointer;
}
.plus-btn:hover { color: var(--c-accent); border-color: var(--c-accent); }
/* Left of the ECharts toolbox (two 12px icons at the top right). */
.help { position: absolute; top: 15px; right: 72px; z-index: 1; color: var(--c-text-dim); font-size: 14px; cursor: help; }
.help:hover { color: var(--c-text); }
/* Transparent boxes over the ECharts-drawn lane icons. */
/* pointer, not grab: Chromium draws grab as an oversized bitmap on scaled Windows displays. */
.lane-hit { position: absolute; z-index: 1; border-radius: 2px; cursor: pointer; }
.lane-hit:hover { outline: 1px solid var(--c-accent); }
.lane-hit.drop { outline: 2px solid var(--c-accent); }
.cc-pop {
  z-index: 2500;
  display: flex; flex-direction: column; gap: var(--space-2);
  width: max-content; max-width: 280px; padding: var(--space-3);
  border: 1px solid var(--c-line); border-radius: var(--radius);
  background: var(--c-bg); box-shadow: 0 4px 12px rgb(0 0 0 / 30%);
}
.pop-title { font-size: var(--fs-xs); color: var(--c-text-dim); }
</style>
