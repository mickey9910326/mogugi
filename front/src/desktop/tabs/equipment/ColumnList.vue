<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

// Read down and then across, each column with its own header. Few rows stay in few columns.
const props = defineProps<{ heads: { label: string; width?: string }[]; rows: (string | number)[][] }>();

const MIN_WIDTH = 250, GAP = 24, MIN_ROWS = 5;
const root = ref<HTMLElement>();
const width = ref(0);
let ro: ResizeObserver | undefined;
onMounted(() => {
    if (typeof ResizeObserver === 'undefined') return;
    ro = new ResizeObserver(() => { width.value = root.value?.clientWidth ?? 0; });
    ro.observe(root.value!);
});
onBeforeUnmount(() => ro?.disconnect());

const columns = computed(() => {
    const fit = Math.max(1, Math.floor((width.value + GAP) / (MIN_WIDTH + GAP)));
    const rows = Math.max(MIN_ROWS, Math.ceil(props.rows.length / fit));
    return Array.from({ length: Math.ceil(props.rows.length / rows) }, (_, i) => props.rows.slice(i * rows, (i + 1) * rows));
});
</script>

<template>
  <div ref="root" class="lists" :style="{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 320px))`, columnGap: `${GAP}px` }">
    <table v-for="(c, i) in columns" :key="i">
      <thead><tr><th v-for="h in heads" :key="h.label" :style="{ width: h.width }">{{ h.label }}</th></tr></thead>
      <tbody>
        <tr v-for="(row, k) in c" :key="k">
          <td v-for="(cell, n) in row" :key="n" :title="n ? undefined : String(cell)">{{ cell }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.lists { display: grid; align-items: start; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { padding: 1px 0; line-height: 1.4; border-bottom: 1px solid var(--c-line); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
th { color: var(--c-text-dim); font-size: var(--fs-sm); font-weight: normal; }
th + th, td + td { padding-left: var(--space-2); text-align: right; }
td + td { font-family: var(--font-num); }
</style>
