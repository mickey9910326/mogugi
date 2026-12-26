<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { PetRow } from '@/lib/extraInfo';

// Read down and then across, each column with its own header. Few pets stay in few columns.
const props = defineProps<{ pets: PetRow[] }>();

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
    const rows = Math.max(MIN_ROWS, Math.ceil(props.pets.length / fit));
    return Array.from({ length: Math.ceil(props.pets.length / rows) }, (_, i) => props.pets.slice(i * rows, (i + 1) * rows));
});
</script>

<template>
  <div ref="root" class="lists" :style="{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 320px))`, columnGap: `${GAP}px` }">
    <table v-for="(c, i) in columns" :key="i">
      <thead><tr><th>名稱</th><th>目前</th><th>累積</th></tr></thead>
      <tbody>
        <tr v-for="(p, k) in c" :key="k" data-pet>
          <td :title="p.name">{{ p.name }}</td><td>{{ p.level ?? '—' }}</td><td>{{ p.total ?? '—' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.lists { display: grid; align-items: start; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { padding: 1px 0; border-bottom: 1px solid var(--c-line); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
th { color: var(--c-text-dim); font-size: var(--fs-sm); font-weight: normal; }
th:nth-child(2) { width: 3em; }
th:nth-child(3) { width: 4.5em; }
th + th, td + td { padding-left: var(--space-2); text-align: right; }
td + td { font-family: var(--font-num); }
</style>
