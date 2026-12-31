<script setup lang="ts">
import DIconButton from '../../ui/DIconButton.vue';
import DSwitch from '../../ui/DSwitch.vue';
import DTooltip from '../../ui/DTooltip.vue';
import { HELP, useContribute } from './useContribute';

const { enabled, state, busy, stateText, toggle, openPage } = useContribute();
</script>

<template>
  <div class="contrib" data-contribute>
    <DSwitch
      :model-value="enabled ?? false" :disabled="enabled === null || busy" label="貢獻資料"
      data-contribute-switch @update:model-value="toggle"
    />
    <DTooltip v-if="stateText" :text="stateText" placement="top">
      <span class="dot" :class="{ on: state === 'on' }" :data-contribute-state="state" />
    </DTooltip>
    <DTooltip :text="HELP" placement="top"><i class="mdi mdi-information-outline help" data-contribute-help /></DTooltip>
    <DIconButton icon="mdi-open-in-new" title="開啟出貨紀錄網頁" data-contribute-link @click="openPage" />
  </div>
</template>

<style scoped>
.contrib { flex: none; display: flex; align-items: center; gap: 4px; padding: 6px 8px 6px 12px; border-top: 1px solid var(--c-line); }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c-text-dim); flex: none; }
.dot.on { background: var(--c-ok); }
/* Same box as DIconButton so the ⓘ and the link icon line up. */
.help { display: inline-flex; align-items: center; justify-content: center; width: var(--row-h); height: var(--row-h); line-height: 1; color: var(--c-text-dim); font-size: var(--fs-lg); cursor: help; }
</style>
