<script setup lang="ts">
import { isDimmed, type GearRow } from '@/lib/gearModel';
import { fmtStat } from '@/lib/gearStats';
import DButton from '../../ui/DButton.vue';
import FoldBlock from './FoldBlock.vue';
import { useSourceTable, type SourceTableProps } from './useSourceTable';

const props = defineProps<SourceTableProps>();
defineEmits<{ rowMenu: [e: MouseEvent, row: GearRow] }>();
const open = defineModel<boolean>('open', { default: true });
const { arcana, buffNote, allColumns, columns, cell, totalCell, openRows, allOpen, toggle, toggleAll } = useSourceTable(props);
</script>

<template>
  <FoldBlock v-model:open="open" title="素質來源總表">
    <template #actions>
      <DButton v-if="arcana.others.length" size="sm" data-other-columns :aria-expanded="allColumns" @click="allColumns = !allColumns">
        {{ allColumns ? '只顯示主要欄位' : `顯示全部欄位（還有 ${arcana.others.length} 欄）` }}
      </DButton>
      <DButton size="sm" data-expand-all @click="toggleAll">{{ allOpen ? '全部收合' : '全部展開' }}</DButton>
    </template>
    <div v-if="warning" class="warn" data-gear-warning>{{ warning }}</div>
    <div class="scroll">
      <table data-table>
        <thead>
          <tr>
            <th><div class="source">來源</div></th>
            <th v-for="c in columns" :key="c.key">{{ c.label }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in groups" :key="g.id">
            <tr class="group" data-group-row>
              <th>
                <div class="source">
                <button type="button" class="toggle" :aria-expanded="openRows.has(g.id)" @click="toggle(g.id)">
                  <i class="mdi" :class="openRows.has(g.id) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />{{ g.label }}
                </button>
                </div>
              </th>
              <td v-for="c in columns" :key="c.key">{{ cell(c.key, { stats: g.sum, critCap: g.critCap, sharpness: g.sharpness }) }}</td>
            </tr>
            <template v-if="openRows.has(g.id)">
              <template v-for="r in g.rows" :key="r.key">
              <tr :class="{ dim: isDimmed(g.id, r) }" data-item-row @contextmenu="$emit('rowMenu', $event, r)">
                <th>
                  <div class="source child">
                    <button v-if="r.children" type="button" class="toggle" data-children-toggle :aria-expanded="openRows.has(r.key)" @click="toggle(r.key)">
                      <i class="mdi" :class="openRows.has(r.key) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
                      <span v-if="r.label" class="slot">{{ r.label }}</span><span>{{ r.name }}</span>
                    </button>
                    <template v-else>
                    <!-- The label of a farm row is long and repeats what its name and state say. -->
                    <span v-if="g.id === 'farm' ? r.name === null : r.label" class="slot">{{ g.id === 'farm' ? '農場' : r.label }}</span>
                    <span v-if="r.name !== null" class="name">{{ r.name }}</span>
                    </template>
                    <span v-if="r.extra" class="extra">{{ r.extra }}</span>
                    <span v-if="r.state" class="extra">{{ r.state }}</span>
                    <div v-if="r.sub" class="extra under" data-row-sub>{{ r.sub }}</div>
                    <div v-for="(a, i) in r.awakening" :key="i" class="extra under" data-row-awakening>{{ a.name }} {{ a.value }}</div>
                    <span v-if="r.noFigure" class="extra">缺數值，沒有計入</span>
                  </div>
                </th>
                <td v-for="c in columns" :key="c.key">{{ cell(c.key, r) }}</td>
              </tr>
              <template v-if="r.children && openRows.has(r.key)">
                <tr v-for="(child, i) in r.children" :key="`${r.key}:${i}`" data-child-row>
                  <th>
                    <div class="source grandchild">
                      <span v-if="child.label" class="slot">{{ child.label }}</span>
                      <span v-if="child.name !== null" class="name">{{ child.name }}</span>
                    </div>
                  </th>
                  <td v-for="c in columns" :key="c.key">{{ cell(c.key, child) }}</td>
                </tr>
              </template>
              </template>
            </template>
          </template>
          <!-- Not a source: it is in no total. -->
          <tr class="unsorted" data-unsorted-row>
            <th><div class="source">未知差值</div></th>
            <td v-for="c in columns" :key="c.key">{{ c.key === 'critCap' || c.key === 'sharpness' ? '—' : fmtStat(c.key, unclassified[c.key]) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th><div class="source">素質資訊</div></th>
            <td v-for="c in columns" :key="c.key">{{ totalCell(c.key) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div v-if="buffNote" class="buffs" data-buffs>{{ buffNote }}</div>
  </FoldBlock>
</template>

<style scoped>
.scroll { max-height: 440px; overflow: auto; border: 1px solid var(--c-line); border-radius: var(--radius); }
table { border-collapse: separate; border-spacing: 0; width: 100%; }
th, td {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--c-line);
    background: var(--c-surface);
    white-space: nowrap;
    font-weight: normal;
}
td { text-align: right; font-family: var(--font-num); }
th { text-align: left; }
th:first-child { position: sticky; left: 0; z-index: 1; border-right: 1px solid var(--c-line); }
thead th { position: sticky; top: 0; z-index: 2; color: var(--c-text-dim); }
tfoot th, tfoot td { position: sticky; bottom: 0; z-index: 2; background: var(--c-surface-2); border-top: 1px solid var(--c-line); }
thead th:first-child, tfoot th:first-child { z-index: 3; }
.group th, .group td { background: var(--c-surface-2); }
.unsorted th, .unsorted td, .dim th, .dim td { color: var(--c-text-dim); }
.extra { margin-left: var(--space-2); font-size: var(--fs-xs); color: var(--c-text-dim); }
.under { margin-left: 0; }
.warn { margin-bottom: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); overflow-wrap: anywhere; }
.buffs { margin-top: var(--space-3); font-size: var(--fs-sm); color: var(--c-text-dim); }
.toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--c-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.toggle:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
/* A fixed width, so that opening rows does not widen the sticky first column. */
.source { width: 200px; white-space: normal; overflow-wrap: anywhere; }
.child { box-sizing: border-box; padding-left: var(--space-5); }
.grandchild { box-sizing: border-box; padding-left: calc(var(--space-5) * 2); }
.slot { margin-right: var(--space-3); color: var(--c-text-dim); }
</style>
