<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ChartData, ChartOpts, ChartSpec } from '@/lib/chartProtocol';
import { ccIconUrl } from '@/lib/util';
import DVirtualList from '@/desktop/ui/DVirtualList.vue';
import SkillGroupsPanel from './SkillGroupsPanel.vue';
import StatusIcon from './StatusIcon.vue';
import { SIDE_LABEL } from './skillGroupRows';
import { SPLIT_BOTTOM_MIN, SPLIT_MIN, useSkillView } from './useSkillView';

// The remaining view-contract props are unused here.
const props = defineProps<{ spec?: ChartSpec; data: ChartData | null; opts?: ChartOpts; range?: { min: number; max: number } | null }>();
const emit = defineEmits<{ opts: [opts: Partial<ChartOpts>]; range: [r: { min: number; max: number } | null] }>();

const ROW_HEIGHT = 28;
const KEY_STEP = 20;
const SLOT_ICON = 18;
// Sticky-left pane width; .fixed, the header and the list floor all derive from it.
const FIXED_W = 210;
// Skill column of the all-skills timeline, inside the same pane.
const SKILL_W = 150;
const HEAD_H = 40;
const GUTTER = 24;

const winH = ref(window.innerHeight);
const topEl = ref<HTMLElement>();
let dragY = 0;
let dragH = 0;
let dragId = -1;
function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging.value = true;
    dragId = e.pointerId;
    dragY = e.clientY;
    // The timeline's upper block may be shorter than its limit; drag from what is on screen.
    dragH = payload.value?.skills ? topEl.value?.offsetHeight || topH.value : topH.value;
}
function onMove(e: PointerEvent) {
    if (dragging.value && e.pointerId === dragId) setTopH(dragH + e.clientY - dragY, false);
}
function onUp(e: PointerEvent) {
    if (!dragging.value || e.pointerId !== dragId) return;
    dragging.value = false;
    setTopH(topH.value, true);
}
function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    setTopH(topH.value + (e.key === 'ArrowUp' ? -KEY_STEP : KEY_STEP), true);
}
const onWinResize = () => { winH.value = window.innerHeight; };

const {
    payload, topH, dragging, setTopH, resetSplit, local, activeId, onChange, flushAll, activeGroup, matches,
    onlyMatch, shownHits, lit, hideCol, has, groups, resetSide, head, relTime, stats,
} = useSkillView(props, o => emit('opts', o), winH);
onMounted(() => {
    window.addEventListener('resize', onWinResize);
    window.addEventListener('pagehide', flushAll);
});
onBeforeUnmount(() => {
    window.removeEventListener('resize', onWinResize);
    window.removeEventListener('pagehide', flushAll);
});

const fixedW = computed(() => FIXED_W + (payload.value?.skills ? SKILL_W : 0));
const totalW = computed(() => fixedW.value + groups.value.reduce((n, g) => n + g.width, 0));

// The list scrolls both ways; the header follows its horizontal position.
const headEl = ref<HTMLElement>();
function syncX(e: Event) {
    const t = e.target as HTMLElement;
    if (headEl.value && t.dataset.vlist !== undefined) headEl.value.scrollLeft = t.scrollLeft;
}
</script>

<template>
    <div class="skill">
        <template v-if="payload && local">
            <div ref="topEl" class="top" data-top :style="{ [payload.skills ? 'maxHeight' : 'height']: `${topH}px` }">
                <div class="head"><img v-if="payload.skillIcon" class="skill-icon" data-skill-icon :src="payload.skillIcon" width="24" height="24" alt="">{{ head }}</div>
                <div v-if="payload.stats" class="stats">
                    <div v-for="[k, v] in stats" :key="k" class="stat" data-stat>
                        <div class="k">{{ k }}</div>
                        <div class="v">{{ v }}</div>
                    </div>
                </div>
                <SkillGroupsPanel :state="local" :stats="payload.groupStats" :options="payload.options" :cond-info="payload.condInfo" :active-id="activeId" :compare="!payload.skills"
                    @change="onChange" @select="activeId = $event" />
                <label class="only"><input v-model="onlyMatch" type="checkbox" :disabled="!activeGroup" data-test="only-match"> 只看符合條件的</label>
            </div>
            <div class="splitter" :class="{ on: dragging }" data-splitter role="separator" aria-orientation="horizontal" tabindex="0" aria-label="調整上下區塊高度" :aria-valuemin="SPLIT_MIN" :aria-valuemax="Math.max(SPLIT_MIN, winH - SPLIT_BOTTOM_MIN)" :aria-valuenow="Math.round(topH)"
                @keydown="onKey"
                @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @dblclick="resetSplit"><span class="grip" /></div>
            <div class="grid" data-grid @scroll.capture="syncX">
                <div ref="headEl" class="hscroll">
                    <div class="head-row" data-grid-head :style="{ minWidth: `${totalW + GUTTER}px`, height: `${HEAD_H}px` }">
                        <span class="fixed" :style="{ width: `${fixedW}px` }"><span class="c-time">時間</span><span v-if="payload.skills" class="c-skill" :style="{ width: `${SKILL_W}px` }">技能</span><span class="c-dmg">傷害</span><span class="c-crit" /></span>
                        <span v-for="g in groups" :key="g.side" class="hgroup" :class="{ sep: g.sep }" :style="{ width: `${g.width}px` }">
                            <span class="glabel">
                                {{ SIDE_LABEL[g.side] }}
                                <span class="note" data-hide-note>右鍵可以隱藏CC</span>
                                <button v-if="g.hiddenIds.length" class="reset" :data-reset-side="g.side" @click="resetSide(g)">重設（{{ g.hiddenIds.length }}）</button>
                            </span>
                            <span class="hcells">
                                <span v-for="s in g.slots" :key="s.id" class="cell" :class="{ sep: s.sep, colhl: lit(s.side, s.id) }" data-slot-head @contextmenu.prevent="hideCol(s)">
                                    <StatusIcon class="cc" :class="{ hl: lit(s.side, s.id) }" :src="ccIconUrl('', s.id)" :name="s.name" :title="s.tip" :size="SLOT_ICON" />
                                </span>
                            </span>
                        </span>
                    </div>
                </div>
                <DVirtualList class="list" :items="shownHits" :item-height="ROW_HEIGHT" :min-width="totalW" row-overflow>
                    <template #default="{ item }">
                        <div class="hit" :class="{ dim: !matches(item) }" data-hit>
                            <span class="fixed" :style="{ width: `${fixedW}px` }">
                                <span class="c-time time" data-time>{{ relTime(item.at) }}</span>
                                <span v-if="payload.skills" class="c-skill" data-skill :style="{ width: `${SKILL_W}px` }" :title="payload.skills[item.skillId]?.name">
                                    <img :src="payload.skills[item.skillId]?.icon" width="18" height="18" alt=""><span class="sname">{{ payload.skills[item.skillId]?.name }}</span>
                                </span>
                                <span class="c-dmg dmg" :class="{ delayed: item.delayed }" :title="item.delayed ? '追加傷害（非獨立攻擊）' : undefined">{{ item.damage }}</span>
                                <span class="c-crit crit">{{ item.crit ? '爆' : '' }}</span>
                            </span>
                            <template v-for="g in groups" :key="g.side">
                                <span v-for="s in g.slots" :key="s.id" class="cell" :class="{ sep: s.sep, colhl: lit(s.side, s.id) }" data-cell @contextmenu.prevent="hideCol(s)">
                                    <StatusIcon v-if="has(item, s)" class="cc" :class="{ hl: lit(s.side, s.id) }" :data-cc="s.side"
                                        :src="ccIconUrl('', s.id)" :name="s.name" :title="s.tip" :size="SLOT_ICON" />
                                    <span v-else class="dot" />
                                </span>
                                <span v-if="g.pad" class="gpad" :style="{ width: `${g.pad}px` }" />
                            </template>
                        </div>
                    </template>
                </DVirtualList>
            </div>
        </template>
        <p v-else class="waiting">等待主視窗…</p>
    </div>
</template>

<style scoped>
.skill { display: flex; flex-direction: column; height: 100vh; overflow: hidden; min-height: 0; color: var(--c-text); font-size: var(--fs-md); }
.top { flex: none; box-sizing: border-box; overflow: auto; padding: var(--space-3); }
.splitter { flex: none; height: 6px; display: flex; align-items: center; justify-content: center; cursor: row-resize; touch-action: none;
    border-top: 1px solid var(--c-line); border-bottom: 1px solid var(--c-line); background: var(--c-bg); }
.grip { width: 28px; height: 2px; border-radius: 1px; background: var(--c-text-dim); }
.splitter:hover, .splitter.on { border-color: var(--c-accent); }
.splitter:hover .grip, .splitter.on .grip { background: var(--c-accent); }
.head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
.skill-icon { flex: none; border-radius: 2px; }
.stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--space-2) var(--space-4); margin-bottom: var(--space-4); }
.stat .k { color: var(--c-text-dim); font-size: var(--fs-xs); }
.stat .v { font-family: var(--font-num); font-size: 16px; color: var(--c-number); }
.only { display: inline-flex; align-items: center; gap: var(--space-2); margin-top: var(--space-3); color: var(--c-text-dim); cursor: pointer; }
.grid { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.hscroll { flex: none; overflow: hidden; border-bottom: 1px solid var(--c-line); }
.list { flex: 1; min-height: 0; overflow: auto; }
.hit { display: flex; align-items: center; height: 100%; box-sizing: border-box; border-bottom: 1px solid var(--c-line); }
.head-row { display: flex; align-items: stretch; color: var(--c-text-dim); font-size: var(--fs-xs); box-sizing: border-box; }
.hit.dim .cell, .hit.dim .c-time, .hit.dim .c-skill, .hit.dim .c-dmg, .hit.dim .c-crit { opacity: 0.35; }
.fixed {
    position: sticky; left: 0; z-index: 1; flex: none; display: flex; align-items: center;
    box-sizing: border-box; padding-left: 12px; height: 100%; background: var(--c-bg);
}
.head-row .fixed { align-items: flex-end; padding-bottom: 4px; }
.reset { margin-left: 6px; padding: 0 4px; border: 1px solid var(--c-accent); border-radius: var(--radius); background: none; color: var(--c-accent); font-size: 10px; line-height: 12px; cursor: pointer; }
.note { margin-left: 6px; color: var(--c-text-dim); opacity: 0.7; }
.gpad { flex: none; }
.c-time { flex: none; width: 56px; font-variant-numeric: tabular-nums; }
.time { color: var(--c-text-dim); font-family: var(--font-num); }
.c-skill { flex: none; box-sizing: border-box; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.c-skill img { flex: none; border-radius: 2px; }
.sname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c-dmg { flex: none; width: 110px; text-align: right; font-variant-numeric: tabular-nums; }
.c-crit { flex: none; width: 32px; text-align: center; }
.dmg { color: var(--c-number); font-family: var(--font-num); }
.dmg.delayed { color: var(--c-text-dim); }
.crit { color: var(--c-err); }
.hgroup { flex: none; display: flex; flex-direction: column; box-sizing: border-box; }
.hcells { display: flex; flex: 1; }
.glabel { box-sizing: border-box; height: 14px; line-height: 14px; font-size: 10px; padding-left: 4px; white-space: nowrap; display: flex; align-items: center; }
.cell { flex: none; width: 24px; box-sizing: border-box; align-self: stretch; display: flex; align-items: center; justify-content: center; }
.cell.sep, .hgroup.sep .glabel { border-left: 1px solid var(--c-text-dim); }
.cell.colhl { background: color-mix(in srgb, var(--c-accent) 14%, transparent); }
.dot { width: 4px; height: 4px; border-radius: 50%; background: var(--c-line); }
.cc { opacity: 0.8; border: 1px solid transparent; }
.cc.hl { opacity: 1; border-color: var(--c-accent); box-shadow: 0 0 0 1px var(--c-accent); }
.waiting { margin: auto; color: var(--c-text-dim); }
</style>
