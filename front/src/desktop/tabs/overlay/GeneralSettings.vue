<script setup lang="ts">
import { DEFAULT_PAD, defaultGeneral, MAX_PAD, type OverlayGeneral } from '@/lib/overlaySections';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import DSwitch from '../../ui/DSwitch.vue';
import DTooltip from '../../ui/DTooltip.vue';
import IconButton from './IconButton.vue';
import MemberFilterSettings from './MemberFilterSettings.vue';

type ColorKey = 'warn' | 'gone' | 'ok';
const COLORS: { key: ColorKey; label: string }[] = [
    { key: 'warn', label: '到期提醒' }, { key: 'gone', label: '失效' }, { key: 'ok', label: 'OK' },
];
const set = (mut: (g: OverlayGeneral) => void) => updateOverlaySettings(s => mut(s.general));
const val = (e: Event) => (e.target as HTMLInputElement).value;
const setTenths = (on: boolean) => set(g => { if (on) g.tenths = true; else delete g.tenths; });
const TENTHS_INFO = '剩不到 10 秒時，倒數顯示到 0.1 秒。\n\n'
    + '開啟後，整個 overlay 固定每 0.1 秒更新一次（平常是 0.25 秒），CPU 負擔會增加，圖示越多越明顯。'
    + '電腦較慢，或開啟後遊戲變卡時，建議關閉。';
const resetColors = () => set(g => { const d = defaultGeneral(); g.warn = d.warn; g.gone = d.gone; g.ok = d.ok; });
</script>

<template>
  <div class="ovs-page" data-general>
    <h2>通用</h2>
    <div class="ovs-box">
      <h3>整體</h3>
      <div class="ovs-field">
        <span class="ovs-lbl">縮放</span>
        <input
          data-overlay-scale type="range" min="80" max="150" step="10" aria-label="整體縮放"
          :value="overlaySettings.scale"
          @input="e => updateOverlaySettings(s => { s.scale = Number(val(e)); })"
        >
        <span class="ovs-dim">{{ overlaySettings.scale }}%</span>
      </div>
      <div class="ovs-field">
        <span class="ovs-lbl">倒數小數</span>
        <DSwitch
          data-general-tenths aria-label="倒數顯示到 0.1 秒"
          :model-value="overlaySettings.general.tenths ?? false" @update:model-value="setTenths"
        />
        <DTooltip :text="TENTHS_INFO">
          <i class="mdi mdi-information-outline ovs-info" data-tenths-info tabindex="0" role="img" :aria-label="TENTHS_INFO" />
        </DTooltip>
      </div>
    </div>
    <div class="ovs-box">
      <h3>面板<IconButton kind="reset" data-reset-bg @fire="set(g => { g.bg = defaultGeneral().bg; })" /></h3>
      <div class="ovs-field">
        <span class="ovs-lbl">面板底色</span>
        <input type="color" :value="overlaySettings.general.bg.color" data-general-bg @input="e => set(g => { g.bg.color = val(e); })">
      </div>
      <div class="ovs-field">
        <span class="ovs-lbl">透明度</span>
        <input
          type="range" min="0" max="100" step="5" :value="overlaySettings.general.bg.alpha" data-general-alpha aria-label="透明度"
          @input="e => set(g => { g.bg.alpha = Number(val(e)); })"
        >
        <span class="ovs-dim">{{ overlaySettings.general.bg.alpha }}%</span>
      </div>
      <div class="ovs-field">
        <span class="ovs-lbl">圖示邊距</span>
        <input
          type="range" min="0" :max="MAX_PAD" step="1" :value="overlaySettings.general.bg.pad ?? DEFAULT_PAD" data-general-pad aria-label="圖示邊距"
          @input="e => set(g => { g.bg.pad = Number(val(e)); })"
        >
        <span class="ovs-dim">{{ overlaySettings.general.bg.pad ?? DEFAULT_PAD }} px</span>
      </div>
    </div>
    <div class="ovs-box">
      <h3>提醒顏色<IconButton kind="reset" data-reset-colors @fire="resetColors" /></h3>
      <div v-for="c in COLORS" :key="c.key" class="ovs-field">
        <span class="ovs-lbl">{{ c.label }}</span>
        <input type="color" :value="overlaySettings.general[c.key]" :data-color="c.key" @input="e => set(g => { g[c.key] = val(e); })">
      </div>
    </div>
    <MemberFilterSettings />
  </div>
</template>
