<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    timeRangeMin, timeRangeMax, skillRowLimit, showPetSkills, bossOnlyTarget, setBossOnlyTarget, targetSort, setTargetSort,
} from '@/store';
import { clearAllAliases, hasAnyAlias, randomizeAll } from '@/lib/entityAlias';
import { useSession } from '../../session';
import { useToast } from '../../ui/useToast';
import BattleToolbar from './BattleToolbar.vue';
import PlayerRow from './PlayerRow.vue';
import PlayerListHeader from './PlayerListHeader.vue';
import SkillTable from './SkillTable.vue';
import DpsTimeline from './DpsTimeline.vue';
import BossInfoBar from './BossInfoBar.vue';
import RewardsRow from './RewardsRow.vue';
import BattleSettings from './BattleSettings.vue';
import DButton from '../../ui/DButton.vue';
import DDialog from '../../ui/DDialog.vue';
import TimeFilterBar from './TimeFilterBar.vue';
import CcResetPrompt from './CcResetPrompt.vue';
import { captureBattle, fitShotWidth, SHOT_TEXT, SHOT_WIDTH } from './screenshot';
import { useBattleTab } from './useBattleTab';

const session = useSession();
const toast = useToast();
const {
    settingsOpen, targetId, targetItems, hiddenCount, hideTarget, restoreTargets, players, chartEntities,
    seriesColorById, chartTarget, selfActor, settingsSelfHistory, ccSeen, partyActors, rewardPlayers, rewardFighters,
    rewardFrom, rewardTo, rewardWaiting, bossInfo, realNames, fightStartAt, allArcanaHidden, toggleArcana,
    toggleAllArcana, isOpen, toggleOpen, isDetailed, setDetailed, NO_SEEN,
    seenById, ccValuesById, historyOfById, showAllSkills, toggleShowAll, columns, skillName, openTimeline,
    openSkillTimeline, openSkillHits, editingName, playerMenu, skillMenu, targetMenu, shotContext, confirmClear,
    clearAll,
} = useBattleTab();

// Below this container width every music cell goes icon-only together.
const NARROW_PX = 720;

const root = ref<HTMLElement>();
const narrow = ref(false);
// Where the rows put the music cell, so the header's 音樂 label sits over it.
const musicLeft = ref<number | null>(null);
function measureMusic() {
    const row = listEl.value?.querySelector<HTMLElement>('.player-row');
    const cell = row?.querySelector<HTMLElement>('.music');
    musicLeft.value = row && cell ? Math.round(cell.getBoundingClientRect().left - row.getBoundingClientRect().left) : null;
}
let ro: ResizeObserver | undefined;

// --- settings and screenshot ---
const capturing = ref(false);
const chartWrap = ref<HTMLElement>();
const timeline = ref<{ snapshot(width: number): string | null }>();
const listEl = ref<HTMLElement>();
watch([() => players.value.length > 0, narrow], () => nextTick(measureMusic), { flush: 'post', immediate: true });

// The clone is laid out at SHOT_WIDTH (wider if an expanded skill table needs it)
// and the chart swapped for a render at its new width.
async function prepareShot(doc: Document) {
    const cloneRoot = doc.querySelector<HTMLElement>('[data-shot-root]');
    if (!cloneRoot) return;
    fitShotWidth(cloneRoot, SHOT_WIDTH);
    const host = doc.querySelector<HTMLElement>('[data-shot-chart]');
    const url = host ? timeline.value?.snapshot(host.clientWidth) : null;
    if (!host || !url) return;
    const img = doc.createElement('img');
    img.src = url;
    img.style.cssText = `display:block;width:${host.clientWidth}px;height:${host.clientHeight}px`;
    host.replaceChildren(img);
    await img.decode().catch(() => undefined);
}

async function screenshot() {
    if (capturing.value || !chartWrap.value || !listEl.value) return;
    capturing.value = true;
    try {
        const result = await captureBattle({ chart: chartWrap.value, list: listEl.value }, {
            version: __APP_VERSION__, client: session.source?.value?.ClientVersion, context: shotContext.value,
        }, prepareShot);
        toast.show(SHOT_TEXT[result]);
    } catch (e) {
        console.error('screenshot failed:', e);
        toast.show(SHOT_TEXT.failed);
    } finally {
        capturing.value = false;
    }
}

onMounted(() => {
    if (root.value && typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(entries => {
            narrow.value = (entries[0]?.contentRect.width ?? 0) < NARROW_PX;
            measureMusic();
        });
        ro.observe(root.value);
    }
});
onBeforeUnmount(() => ro?.disconnect());
</script>

<template>
  <div ref="root" class="battle" data-shot-root>
    <BattleToolbar
      v-model:target="targetId"
      :boss-only="bossOnlyTarget"
      :items="targetItems"
      :hidden-count="hiddenCount"
      :has-alias="hasAnyAlias"
      :arcana-hidden="allArcanaHidden"
      @update:boss-only="setBossOnlyTarget"
      :sort="targetSort"
      @update:sort="setTargetSort"
      @hide-target="hideTarget"
      @restore-targets="restoreTargets"
      @target-menu="targetMenu"
      @random-names="randomizeAll([...realNames])"
      @restore-names="clearAllAliases()"
      @toggle-arcana="toggleAllArcana"
      @clear="confirmClear = true"
      :capturing="capturing"
      @settings="settingsOpen = true"
      @screenshot="screenshot"
    />
    <TimeFilterBar :origin="fightStartAt" />
    <div ref="chartWrap">
      <DpsTimeline ref="timeline" :entities="chartEntities" :target="chartTarget" :party-actors="partyActors">
        <template v-if="bossInfo" #header><BossInfoBar :info="bossInfo" /></template>
      </DpsTimeline>
    </div>
    <div ref="listEl" class="list">
      <PlayerListHeader v-if="players.length > 0" :narrow="narrow" :music-left="musicLeft" />
      <PlayerRow
        v-for="p in players"
        :key="p.id"
        :vm="p"
        :expanded="isOpen(p.realName)"
        :narrow="narrow"
        :origin="fightStartAt"
        :series-color="seriesColorById.get(p.id)"
        :known-real-names="realNames"
        :editing="editingName === p.realName"
        @update:editing="v => (editingName = v ? p.realName : null)"
        @toggle="toggleOpen(p.realName)"
        @arcana="toggleArcana(p.id)"
        @timeline="openTimeline(p)"
        @skill-timeline="openSkillTimeline(p)"
        @menu="e => playerMenu(e, p)"
      >
        <SkillTable
          v-if="isOpen(p.realName)"
          :vm="p"
          :columns="columns"
          :limit="skillRowLimit"
          :show-all="showAllSkills.has(p.realName)"
          :show-pet="showPetSkills"
          :min-at="timeRangeMin"
          :max-at="timeRangeMax"
          :skill-name="skillName"
          :detailed="isDetailed(p.realName)"
          :history-of="historyOfById[p.id]"
          :seen="seenById[p.id] ?? NO_SEEN"
          :values="ccValuesById[p.id]"
          @update:detailed="v => setDetailed(p.realName, v)"
          @hits="id => openSkillHits(p, id)"
          @menu="(e, row) => skillMenu(e, p, row)"
          @toggle-all="toggleShowAll(p.realName)"
        />
      </PlayerRow>
      <RewardsRow :players="rewardPlayers" :fighters="rewardFighters" :from="rewardFrom" :to="rewardTo" :waiting="rewardWaiting" />
      <div v-if="players.length === 0" class="empty">尚無戰鬥資料</div>
    </div>
    <BattleSettings v-model="settingsOpen" :target="chartTarget" :self="selfActor" :self-history="settingsSelfHistory" :cc-seen="ccSeen" />
    <CcResetPrompt />
    <DDialog v-model="confirmClear" title="清除資料">
      <span data-clear-confirm>清除戰鬥分頁的所有資料（含已載入的紀錄）？已存的戰鬥紀錄檔不受影響。</span>
      <template #actions>
        <DButton @click="confirmClear = false">取消</DButton>
        <DButton variant="danger" data-clear-ok @click="clearAll">清除</DButton>
      </template>
    </DDialog>
  </div>
</template>

<style scoped>
.battle { display: flex; flex-direction: column; min-height: 100%; padding: var(--space-3); }
.list { min-width: 0; }
.empty { padding: var(--space-5); color: var(--c-text-dim); text-align: center; }
</style>
