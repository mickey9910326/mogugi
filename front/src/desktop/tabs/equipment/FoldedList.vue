<script setup lang="ts">
import type { GearStatKey } from '@/lib/gearStats';
import StatLines from './StatLines.vue';
import { useFoldedList } from './useFoldedList';

// The single items of a source behind a button, with the sum always in sight. The choice is remembered per source.
const props = defineProps<{ id: string; count: number; sum: Partial<Record<GearStatKey, number>>; critCap?: number | null }>();
const { open, toggle, sumRows } = useFoldedList(props);
</script>

<template>
  <div>
    <div data-list-sum>
      <div class="sum"><span>合計</span><span v-if="!sumRows.length">—</span></div>
      <StatLines :lines="sumRows" />
    </div>
    <button type="button" class="toggle" :data-list-fold="id" :aria-expanded="open" @click="toggle">
      <i class="mdi" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />各項（{{ count }}）
    </button>
    <slot v-if="open" />
  </div>
</template>

<style scoped>
.sum { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; }
.toggle {
    display: flex; align-items: center; gap: var(--space-2); width: 100%;
    padding: var(--space-2) 0; border: 0; background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.toggle:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
</style>
