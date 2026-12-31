<script setup lang="ts">
import { onActivated } from 'vue';
import { buildGearData } from '@/vendor/gear/data.js';
import DButton from '../../ui/DButton.vue';
import DSwitch from '../../ui/DSwitch.vue';
import CircleDetail from './CircleDetail.vue';
import CharacterInfo from './CharacterInfo.vue';
import ExtraInfo from './ExtraInfo.vue';
import FoldBlock from './FoldBlock.vue';
import GearCodeBar from './GearCodeBar.vue';
import ReadGuide from './ReadGuide.vue';
import SourceBoard from './SourceBoard.vue';
import SourceDetail from './SourceDetail.vue';
import StardustDetail from './StardustDetail.vue';
import SourceTable from './SourceTable.vue';
import StatInfo from './StatInfo.vue';
import { useEquipmentTab } from './useEquipmentTab';

const {
    autoFetch, refresh, data, gearInput, tables, extraTables, warning, reads, lacking, weaponSet, cells, runes, worn, model, tableGroups, sources, classId, stardust, circles, skills, picked, selected, selectedRow, selectedGroup, selectedTip, totemTips, totemsRead, folded, copy, slotMenu, rowMenu, retry,
} = useEquipmentTab();
// The tab is kept alive, so opening it again is the chance to read what failed.
onActivated(retry);
const NO_TABLES = { data: buildGearData({}) };

// By title, for this run only.
const fold = (title: string) => ({
    open: !folded.value.has(title),
    'onUpdate:open': (open: boolean) => { if (open) folded.value.delete(title); else folded.value.add(title); },
});
</script>

<template>
  <div class="eq">
    <div class="toolbar">
      <span class="wip" data-wip>開發中</span>
      <DSwitch v-model="autoFetch" label="自動更新" />
      <DButton size="sm" data-refresh :disabled="autoFetch" @click="refresh">重新整理</DButton>
    </div>

    <ReadGuide :items="reads" :replay="data.reads?.replay ?? false" />
    <GearCodeBar :input="gearInput" :lacking="lacking" @copy="copy" />

    <div class="cols">
      <FoldBlock class="block" title="基本資訊" v-bind="fold('基本資訊')">
        <CharacterInfo :name="data.name" :panel="data.panel" :profile="data.profile" />
      </FoldBlock>
      <FoldBlock class="block" title="素質資訊" v-bind="fold('素質資訊')">
        <StatInfo
          :totals="model.totals"
          :class-id="classId"
          :final-damage="model.finalDamage"
          :crit="model.crit"
          :sharpness="model.sharpnessColumn.value"
          :loading="!tables"
          :version="tables?.version ?? null"
          :warning="warning"
          @copy="copy"
        />
      </FoldBlock>
      <FoldBlock class="block" title="素質來源" v-bind="fold('素質來源')">
        <SourceBoard
          v-model:set="weaponSet"
          :cells="cells"
          :groups="sources"
          :selected="selected"
          :farm="data.farm"
          :circles="circles"
          :runes="runes"
          :read="totemsRead"
          :worn="worn"
          :loading="!tables"
          @select="picked = $event"
          @slot-menu="slotMenu"
        />
      </FoldBlock>
      <!-- Keyed so that another source starts scrolled to the top. -->
      <FoldBlock :key="selected" class="block detail-block" title="明細" v-bind="fold('明細')">
        <CircleDetail v-if="selected === 'circles'" :circles="circles" :loading="!tables" />
        <SourceDetail
          v-else
          :row="selectedRow"
          :group="selectedGroup"
          :tip="selectedTip"
          :totem-tips="totemTips"
          :totems-read="totemsRead"
          :farm="data.farm"
          :skills="skills"
          :runes="runes"
          :worn="worn"
        />
        <StardustDetail v-if="selected === 'p:54' && stardust" :stardust="stardust" :data="(tables ?? NO_TABLES).data" />
      </FoldBlock>
    </div>

    <SourceTable
      class="block"
      v-bind="fold('素質來源總表')"
      :groups="tableGroups"
      :cap="model.capColumn"
      :sharpness="model.sharpnessColumn"
      :totals="model.totals"
      :unclassified="model.unclassified"
      :buffs="model.buffs"
      :class-id="classId"
      :warning="warning"
      @row-menu="rowMenu"
    />

    <FoldBlock class="block extra" title="星盤、特性、寵物與娃娃包" v-bind="fold('星盤、特性、寵物與娃娃包')">
      <ExtraInfo
        :astrology="data.astrology"
        :skill-ranks="data.profile?.skillRanks ?? null"
        :pets="data.pets"
        :dolls="data.dolls"
        :reads="data.reads"
        :tables="extraTables"
      />
    </FoldBlock>
  </div>
</template>

<style scoped>
/* A size container: the layout follows its width, the detail its height. */
.eq {
    container-type: size;
    height: 100%; overflow-y: auto; padding: var(--space-4); box-sizing: border-box; scrollbar-gutter: stable;
}
.toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-4); margin-bottom: var(--space-3); }
.wip {
    flex: none; padding: 0 var(--space-2); border: 1px solid var(--c-warn); border-radius: var(--radius);
    color: var(--c-warn); font-size: var(--fs-sm);
}
/* One column; two when both fit, never more. */
.cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
    margin-bottom: var(--space-4);
}
.block {
    min-width: 0;
    padding: var(--space-4);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-surface);
}
.extra { margin-top: var(--space-4); }
/* 812px = two 400px columns and the gap. */
@container (min-width: 812px) {
    .cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    /* The source board is far taller than the window; keep the detail beside it in view. */
    .detail-block { position: sticky; top: 0; align-self: start; max-height: 100cqh; overflow-y: auto; box-sizing: border-box; }
}
</style>
