<script setup lang="ts">
import { LONG_CODE, gearPageUrl, type GearInput } from '@/lib/gearCode';
import { openExternal } from '@/lib/openExternal';
import DButton from '../../ui/DButton.vue';
import DTextField from '../../ui/DTextField.vue';
import { useGearCode } from './useGearCode';

const props = defineProps<{
    input: Omit<GearInput, 'version' | 'now'>;
    /** What was not read, by name. */
    lacking: string[];
}>();
const emit = defineEmits<{ copy: [text: string] }>();
const { code } = useGearCode(props);
</script>

<template>
  <div class="bar" data-gear-code>
    <div class="code">
      <label class="lab" for="gear-code">裝備代碼</label>
      <DTextField
        id="gear-code"
        class="field"
        readonly
        :model-value="code"
        :disabled="!input.profile"
        :placeholder="input.profile ? '' : '讀到角色與裝備後會出現'"
        @focus="($event.target as HTMLInputElement).select()"
      />
      <DButton data-gear-copy :disabled="!code" @click="emit('copy', code)">複製</DButton>
      <DButton data-gear-open :disabled="!code" @click="openExternal(gearPageUrl(code))">在網頁開啟</DButton>
    </div>
    <p v-if="code && lacking.length" class="warn" data-gear-lacking>
      還缺：{{ lacking.join('、') }}。這些不會放進代碼，也不會算進素質。
    </p>
    <p v-if="code.length > LONG_CODE" class="warn" data-gear-long>
      代碼太長，「在網頁開啟」可能打不開。請按「複製」後到網頁貼上。
    </p>
  </div>
</template>

<style scoped>
.bar { margin-bottom: var(--space-4); }
.code { display: flex; align-items: center; gap: var(--space-3); }
.lab { flex: none; font-size: var(--fs-md); color: var(--c-text-dim); }
.field { flex: 1; min-width: 0; }
.warn { margin: var(--space-2) 0 0; color: var(--c-warn); font-size: var(--fs-sm); }
</style>
