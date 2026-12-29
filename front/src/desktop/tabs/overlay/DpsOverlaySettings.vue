<script setup lang="ts">
import { DPS_FONT_PX } from '@/lib/overlaySections';
import { overlaySettings } from '../../overlay/overlayLink';
import DButton from '../../ui/DButton.vue';
import DCheckbox from '../../ui/DCheckbox.vue';
import IconButton from './IconButton.vue';
import PanelBgField from './PanelBgField.vue';
import SizeField from './SizeField.vue';
import { COLUMNS, MAX_ROWS, MIN_ROWS, TOP, useDpsSettings } from './useDpsSettings';

const { d, set, setFont, resetLook, rows, stepRows } = useDpsSettings();
</script>

<template>
  <div class="ovs-page" data-dps-page>
    <h2>簡易戰鬥資訊</h2>
    <div class="ovs-box">
      <h3>外觀<IconButton kind="reset" data-reset-look @fire="resetLook" /></h3>
      <div class="ovs-field">
        <span class="ovs-lbl">字體大小</span>
        <SizeField :model-value="{ size: d.font, px: d.fpx }" :presets="DPS_FONT_PX" :min="10" :max="40" @update:model-value="setFont" />
      </div>
      <div class="ovs-field">
        <span class="ovs-lbl">顯示列數</span>
        <DButton size="sm" data-rows-dec aria-label="減少列數" :disabled="rows <= MIN_ROWS" @click="stepRows(-1)">−</DButton>
        <span class="rows-val" data-rows-val>{{ rows }}</span>
        <DButton size="sm" data-rows-inc aria-label="增加列數" :disabled="rows >= MAX_ROWS" @click="stepRows(1)">＋</DButton>
      </div>
      <PanelBgField :model-value="d.bg" :fallback="overlaySettings.general.bg" @update:model-value="v => set(x => { x.bg = v; })" />
    </div>
    <div class="ovs-box">
      <h3>內容</h3>
      <div class="ovs-field">
        <span class="ovs-lbl">每列顯示</span>
        <DCheckbox
          v-for="c in COLUMNS" :key="c.key" :model-value="d.columns[c.key]" :label="c.label"
          @update:model-value="v => set(x => { x.columns[c.key] = v; })"
        />
      </div>
      <div class="ovs-field">
        <span class="ovs-lbl">頂部資訊</span>
        <DCheckbox
          v-for="c in TOP" :key="c.key" :model-value="d.top[c.key]" :label="c.label"
          @update:model-value="v => set(x => { x.top[c.key] = v; })"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.rows-val { min-width: 2em; text-align: center; font-family: Consolas, "Cascadia Mono", "Courier New", ui-monospace, monospace; }
</style>
