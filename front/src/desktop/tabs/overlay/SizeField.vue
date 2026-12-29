<script setup lang="ts">
import { computed } from 'vue';
import type { SizeChoice, SizePresets } from '@/lib/overlaySections';
import DSegmented from '../../ui/DSegmented.vue';
import { pickSize, sizeOptions, sizePx, typedSize, type SizeValue } from './sizeChoices';

export type { SizeValue };
const props = defineProps<{ presets: SizePresets; min: number; max: number }>();
const model = defineModel<SizeValue>({ required: true });

const OPTIONS = computed(() => sizeOptions(props.presets));
const current = computed(() => sizePx(model.value, props.presets));

const pick = (size: SizeChoice) => { model.value = pickSize(model.value, size, props.presets); };
function typed(raw: string) {
    const next = typedSize(raw, props.min, props.max);
    if (next) model.value = next;
}
</script>

<template>
  <span class="size-field">
    <DSegmented :model-value="model.size" :options="OPTIONS" @update:model-value="pick" />
    <span class="px">
      <input
        class="ovs-num" type="number" :min="min" :max="max" :value="current"
        :disabled="model.size !== 'c'" data-size-px
        @change="e => typed((e.target as HTMLInputElement).value)"
      > px
    </span>
  </span>
</template>

<style scoped>
.size-field { display: inline-flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.px { white-space: nowrap; }
</style>
