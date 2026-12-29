<script setup lang="ts">
import { skillRankLabel } from '@/lib/characterInfo';
import { statRows } from '@/lib/gearStats';
import ItemTip from '../../ui/ItemTip.vue';
import FoldedList from './FoldedList.vue';
import StatLines from './StatLines.vue';
import { useSourceDetail, type SourceDetailProps } from './useSourceDetail';

// The full content of the selected source: a row (worn slot, rune, totem) or a whole group.
const props = defineProps<SourceDetailProps>();
const { kind, rune, farmLine, title, sections, openTips, toggleTip, folded } = useSourceDetail(props);
</script>

<template>
  <div class="detail" data-detail>
    <div class="title" data-detail-title>{{ title }}</div>

    <template v-if="kind === 'p'">
      <div v-if="row?.note" class="line" data-note><span>{{ row.note.label }}</span><span class="num">{{ row.note.value }}</span></div>
      <ItemTip v-if="tip" :tip="tip" />
      <div v-else-if="row!.name === null" class="dim">{{ worn ? '無' : '—' }}</div>
      <template v-if="row?.awakening">
        <h4>覺醒能力</h4>
        <div v-for="(a, i) in row.awakening" :key="`awake:${i}`" class="item" data-awakening>
          <div class="line"><span>{{ a.name }}</span><span class="num">{{ a.value }}</span></div>
          <StatLines :lines="[{ label: '等級', value: `${a.level}` }]" />
        </div>
      </template>
      <div v-for="(t, i) in row?.inactive" :key="`off:${i}`" class="dim" data-condition>條件不符合，沒有生效{{ t && `：${t}` }}</div>
    </template>

    <template v-else-if="kind === 'ogham'">
      <div v-if="!runes" class="dim">—</div>
      <template v-else-if="rune">
        <StatLines :lines="[
          { label: '等級', value: `${rune.level}` },
          { label: '選項', value: `${rune.options.filter(o => o).length} 個` },
          ...statRows(row!.stats),
        ]" />
      </template>
      <div v-else class="dim">無</div>
    </template>

    <template v-else>
      <template v-if="kind === 'farm'">
        <div>{{ farmLine.value }}</div>
      </template>
      <component :is="folded ? FoldedList : 'div'" v-bind="folded">
        <template v-for="s in sections" :key="s.heading">
          <h4 v-if="s.heading">{{ s.heading }}</h4>
          <template v-for="r in s.rows" :key="r.key">
            <div class="item" :class="{ dim: r.dim }" data-source-row>
              <div class="line">
                <button v-if="r.tip" type="button" class="open" :aria-expanded="openTips.has(r.key)" @click="toggleTip(r.key)">
                  <i class="mdi" :class="openTips.has(r.key) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />{{ r.name }}
                </button>
                <span v-else>{{ r.name }}</span>
                <span v-if="r.state" class="dim">{{ r.state }}</span>
              </div>
              <StatLines :lines="r.lines" />
            </div>
            <ItemTip v-if="r.tip && openTips.has(r.key)" :tip="r.tip" />
          </template>
        </template>
      </component>
      <div v-if="!sections.length && kind !== 'farm'" class="dim">{{ kind === 'totem' && totemsRead ? '無' : '—' }}</div>
      <template v-if="kind === 'skill' && skills?.length">
        <h4>目前秘法技能</h4>
        <div v-for="s in skills" :key="s.id" class="line" data-skill>
          <span>{{ s.name }}</span>
          <span>{{ skillRankLabel(s.rank) }}</span>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.title { margin-bottom: var(--space-3); font-size: var(--fs-lg); font-weight: bold; overflow-wrap: anywhere; }
.line {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--space-1) var(--space-3);
    padding: var(--space-1) 0; overflow-wrap: anywhere;
}
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.item { padding-bottom: var(--space-2); }
.num { font-family: var(--font-num); }
.dim { color: var(--c-text-dim); }
.open { display: inline-flex; align-items: center; gap: var(--space-2); padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.open:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.detail :deep(.item-tip) { max-width: none; margin-top: var(--space-3); }
</style>
