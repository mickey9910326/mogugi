<script setup lang="ts">
import { useSourceBoard, type SourceBoardProps } from './useSourceBoard';
import type { BoardCell } from '@/lib/equipBoard';
import DSegmented from '../../ui/DSegmented.vue';
import EquipSlot from './EquipSlot.vue';

const props = defineProps<SourceBoardProps>();
const set = defineModel<0 | 1>('set', { required: true });
const emit = defineEmits<{ select: [id: string]; slotMenu: [e: MouseEvent, cell: BoardCell] }>();
const SETS: { value: 0 | 1; label: string }[] = [{ value: 0, label: 'I' }, { value: 1, label: 'II' }];
const { main, rows, runeSlots, circleText, farmState, totemText, summary, group, others } = useSourceBoard(props);
</script>

<template>
  <div class="sources">
    <div class="head">
      <h4>裝備</h4>
      <DSegmented v-model="set" :options="SETS" data-set-switch aria-label="武器組" />
    </div>
    <div class="main">
      <EquipSlot
        v-for="c in main"
        :key="c.area"
        :cell="c"
        :read="worn"
        :selected="selected === `p:${c.pocket}`"
        :style="{ gridArea: c.area }"
        @select="emit('select', `p:${c.pocket}`)"
        @contextmenu="emit('slotMenu', $event, c)"
      />
    </div>

    <template v-for="row in rows" :key="row.label">
      <h4>{{ row.label }}</h4>
      <div class="grid">
        <EquipSlot
          v-for="c in row.cells"
          :key="c.pocket"
          compact
          :cell="c"
          :read="worn"
          :selected="selected === `p:${c.pocket}`"
          @select="emit('select', `p:${c.pocket}`)"
          @contextmenu="emit('slotMenu', $event, c)"
        />
      </div>
    </template>

    <h4>歐甘符文</h4>
    <div class="grid">
      <button
        v-for="r in runeSlots"
        :key="r.id"
        type="button"
        class="src"
        :data-source="r.id"
        :aria-pressed="selected === r.id"
        @click="emit('select', r.id)"
      >
        <span class="dim">{{ r.label }}</span>
        <span>{{ r.value }}</span>
        <span v-if="r.extra" class="dim">{{ r.extra }}</span>
      </button>
    </div>

    <h4>其他加成</h4>
    <button type="button" class="src line" data-source="farm" :aria-pressed="selected === 'farm'" @click="emit('select', 'farm')">
      <span>農場物品</span>
      <span class="farm">
        <span :class="farmState.state">{{ farmState.value }}</span>
        <span v-if="props.farm?.recorded" class="dim">{{ summary(group('farm')) }}</span>
      </span>
    </button>
    <button type="button" class="src line" data-source="totem" :aria-pressed="selected === 'totem'" @click="emit('select', 'totem')">
      <span>圖騰</span>
      <span class="dim">{{ totemText }}</span>
    </button>
    <button
      v-for="o in others"
      :key="o.id"
      type="button"
      class="src line"
      :data-source="o.id"
      :aria-pressed="selected === o.id"
      @click="emit('select', o.id)"
    >
      <span>{{ o.label }}</span>
      <span class="dim">{{ o.value }}</span>
    </button>
    <button type="button" class="src line" data-source="circles" :aria-pressed="selected === 'circles'" @click="emit('select', 'circles')">
      <span>魔法陣</span>
      <span class="dim">{{ circleText }}</span>
    </button>
  </div>
</template>

<style scoped>
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-2); }
.head h4 { margin: 0; }
.main {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-areas: "accl head accr" "wl body wr" "hand foot robe";
    gap: 6px;
}
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
.src {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-3);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-md);
    overflow-wrap: anywhere;
    cursor: pointer;
}
.src.line {
    flex-direction: row; flex-wrap: wrap; justify-content: space-between;
    width: 100%; margin-bottom: var(--space-2); text-align: left;
}
.src:hover { border-color: var(--c-text-dim); }
.src:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.src[aria-pressed="true"] { border-color: var(--c-accent); background: var(--c-surface-2); }
.dim { font-size: var(--fs-sm); color: var(--c-text-dim); }
/* The summary goes under the state where both do not fit. */
.farm { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-1) var(--space-3); min-width: 0; }
.ok { color: var(--c-ok); }
.short { color: var(--c-accent); }
</style>
