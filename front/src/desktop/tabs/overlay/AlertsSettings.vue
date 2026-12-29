<script setup lang="ts">
import type { SizeStep } from '@/lib/overlaySettings';
import { overlaySettings } from '../../overlay/overlayLink';
import DSegmented from '../../ui/DSegmented.vue';
import DSwitch from '../../ui/DSwitch.vue';
import DButton from '../../ui/DButton.vue';
import DIconButton from '../../ui/DIconButton.vue';
import DSelect from '../../ui/DSelect.vue';
import OpacityRange from './OpacityRange.vue';
import BgColorField from './BgColorField.vue';
import AlertRuleEditor from './AlertRuleEditor.vue';
import { DEFAULT_CC_ID, ruleSummary } from './ruleSummary';
import { ALERT_SIZES as SIZES, setAlerts, setVoice, useAlertsSettings } from './useAlertsSettings';

const {
    nameOf, rules, editing, addRule, missingDefaults, restoreDefaults, patchRule, removeRule, voiceItems, preview,
} = useAlertsSettings();
</script>

<template>
  <div class="settings">
    <div class="setting">
      <div class="lbl">透明度</div>
      <OpacityRange
        data-alerts-opacity
        :model-value="overlaySettings.alerts.opacity"
        @update:model-value="v => setAlerts(a => { a.opacity = v; })"
      />
    </div>
    <div class="setting">
      <div class="lbl">底色</div>
      <BgColorField
        data-alerts-bg
        :model-value="overlaySettings.alerts.bg"
        @update:model-value="v => setAlerts(a => { a.bg = v; })"
      />
    </div>
    <div class="setting">
      <div class="lbl">字級</div>
      <DSegmented
        :model-value="overlaySettings.alerts.fontSize"
        :options="[...SIZES]"
        @update:model-value="(v: SizeStep) => setAlerts(a => { a.fontSize = v; })"
      />
    </div>

    <section class="block" data-voice>
      <div class="title">語音</div>
      <div class="setting">
        <div class="lbl">語音</div>
        <DSelect
          class="voice-select"
          :model-value="overlaySettings.voice.voiceName"
          :items="voiceItems"
          @update:model-value="v => setVoice(x => { x.voiceName = v; })"
        />
      </div>
      <div class="setting">
        <div class="lbl">語速</div>
        <span class="range">
          <input
            data-voice-rate type="range" min="0.6" max="1.8" step="0.1" aria-label="語速"
            :value="overlaySettings.voice.rate"
            @input="e => setVoice(x => { x.rate = Number((e.target as HTMLInputElement).value); })"
          >
          <span class="val">{{ overlaySettings.voice.rate.toFixed(1) }}x</span>
        </span>
      </div>
      <div class="setting">
        <div class="lbl">音量</div>
        <span class="range">
          <input
            data-voice-volume type="range" min="0" max="100" step="1" aria-label="音量"
            :value="overlaySettings.voice.volume"
            @input="e => setVoice(x => { x.volume = Number((e.target as HTMLInputElement).value); })"
          >
          <span class="val">{{ overlaySettings.voice.volume }}%</span>
        </span>
      </div>
      <div class="setting">
        <div class="lbl">靜音</div>
        <DSwitch
          data-voice-muted
          :model-value="overlaySettings.voice.muted"
          @update:model-value="v => setVoice(x => { x.muted = v; })"
        />
      </div>
      <div class="setting">
        <div class="lbl" />
        <DButton size="sm" data-voice-preview @click="preview('', DEFAULT_CC_ID)">試聽</DButton>
      </div>
    </section>

    <section class="block" data-rules>
      <div class="head">
        <span class="title">提醒規則</span>
        <span class="grow" />
        <DButton v-if="missingDefaults.length" size="sm" data-restore-rules @click="restoreDefaults">恢復預設規則</DButton>
        <DButton size="sm" data-add-rule @click="addRule">新增規則</DButton>
      </div>
      <div v-if="rules.length === 0" class="note" data-no-rules>尚未設定任何規則</div>
      <div v-for="r in rules" :key="r.id" class="rule" data-rule>
        <div class="rrow">
          <DSwitch
            :model-value="r.enabled"
            @update:model-value="(v: boolean) => patchRule({ ...r, enabled: v })"
          />
          <span class="summary" :class="{ off: !r.enabled }" data-rule-summary>{{ ruleSummary(r, nameOf) }}</span>
          <DIconButton
            :icon="editing === r.id ? 'mdi-chevron-up' : 'mdi-pencil-outline'"
            title="編輯"
            data-rule-edit
            @click="editing = editing === r.id ? null : r.id"
          />
          <DIconButton icon="mdi-close" title="刪除" data-rule-remove @click="removeRule(r.id)" />
        </div>
        <AlertRuleEditor
          v-if="editing === r.id"
          :rule="r"
          @update:rule="patchRule"
          @preview="preview(r.voiceMessage || r.textMessage, r.ccId, r.kind)"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings { display: flex; flex-direction: column; gap: var(--space-4); }
.setting { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); }
.block { display: flex; flex-direction: column; gap: var(--space-3); }
.head { display: flex; align-items: center; gap: var(--space-3); }
.grow { flex: 1; }
.title { font-size: var(--fs-md); font-weight: 600; }
.voice-select { width: 240px; }
.range { display: inline-flex; align-items: center; gap: var(--space-3); }
.range input { width: 160px; accent-color: var(--c-accent); }
.val { width: 3.5em; text-align: right; color: var(--c-text-dim); font-size: var(--fs-sm); }
.note { color: var(--c-text-dim); font-size: var(--fs-sm); }
.rule { border: 1px solid var(--c-line); }
.rrow { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); }
.summary { flex: 1; min-width: 0; font-size: var(--fs-sm); }
.summary.off { color: var(--c-text-dim); }
</style>
