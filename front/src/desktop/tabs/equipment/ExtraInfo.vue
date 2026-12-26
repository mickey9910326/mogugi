<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ownerAstrology, ownerDolls, ownerPet, ownerReads } from '@/protocols';
import { itemNameMap, raceNameMap, skillNameMap } from '@/store';
import { cardGroups, chartRows, deckInfo, dollRows, petRows, traitRows, type ExtraTables } from '@/lib/extraInfo';
import { UNREADABLE } from '@/lib/gearReads';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import ColumnList from './ColumnList.vue';
import GameIcon from '../../ui/GameIcon.vue';
import DSegmented from '../../ui/DSegmented.vue';

// What is only looked at, so every part starts folded. None of it is in the totals.
const props = defineProps<{
    astrology: ownerAstrology | null;
    skillRanks: Record<string, number> | null;
    pets: ownerPet[] | null;
    dolls: ownerDolls | null;
    reads: ownerReads | null;
    tables: ExtraTables;
}>();

const unread = (part: 'charts' | 'cards' | 'pets' | 'dolls') => props.reads?.[part]?.failed ? UNREADABLE : '還沒讀到';

const charts = computed(() => props.astrology?.charts ?? null);
const active = computed(() => props.astrology?.active ?? null);
const picked = ref<number | null>(null);
const shown = computed({
    get: () => picked.value ?? active.value ?? Math.max(0, charts.value?.findIndex(c => c) ?? 0),
    set: i => { picked.value = i; },
});
const chartTabs = computed(() => (charts.value ?? []).map((_, i) => ({ value: i, label: `第 ${i + 1} 組${i === active.value ? '（使用中）' : ''}` })));
const chart = computed(() => {
    const slots = charts.value?.[shown.value];
    return slots ? chartRows(slots, props.tables, skillNameMap.value) : [];
});
const deck = computed(() => props.astrology?.deck && deckInfo(props.astrology.deck, props.astrology.cardLevels, props.tables));
const deckEmpty = computed(() => !props.astrology?.deck?.some(c => c));
const rest = computed(() => props.astrology?.cardLevels && cardGroups(props.astrology.deck, props.astrology.cardLevels, props.tables));

const traits = computed(() => props.skillRanks && traitRows(props.skillRanks, skillNameMap.value, props.tables));
const PET_HEADS = [{ label: '名稱' }, { label: '目前', width: '3em' }, { label: '累積', width: '4.5em' }];
const pets = computed(() => petRows(props.pets ?? [], raceNameMap.value).map(p => [p.name, p.level ?? '—', p.total ?? '—']));
const DOLL_HEADS = [{ label: '名稱' }, { label: '狀態', width: '4.5em' }];
const dolls = computed(() => props.dolls && dollRows(props.dolls, itemNameMap.value).map(d => [d.name, d.out ? '召喚中' : '']));

const chartSummary = computed(() => {
    if (!charts.value) return unread('charts');
    if (!charts.value.some(c => c)) return '沒有星盤';
    return active.value === null ? '' : `使用中：第 ${active.value + 1} 組`;
});
const parts = computed(() => [
    { id: 'astrology', title: '星盤與卡牌', summary: chartSummary.value, has: !!props.astrology },
    { id: 'traits', title: '戰鬥特性', summary: !traits.value ? '還沒讀到' : traits.value.length ? `${traits.value.length} 項` : '沒有', has: !!traits.value?.length },
    { id: 'pets', title: '寵物', summary: !props.pets ? unread('pets') : props.pets.length ? `帳號共 ${props.pets.length} 隻` : '沒有寵物', has: !!props.pets?.length },
    { id: 'dolls', title: '娃娃包', summary: !dolls.value ? unread('dolls') : dolls.value.length ? `${dolls.value.length} 個` : '沒有娃娃包', has: !!dolls.value?.length },
]);

// Shared with the lists of the detail, by id.
const KEY = 'equipmentOpenLists';
const stored = () => loadSetting<string[]>(KEY, [], (v): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string'));
const open = ref(new Set(stored()));
function toggle(id: string) {
    const on = !open.value.has(id);
    open.value = new Set([...open.value].filter(x => x !== id).concat(on ? id : []));
    saveSetting(KEY, [...stored().filter(x => x !== id), ...(on ? [id] : [])]);
}
</script>

<template>
  <div>
    <div v-for="p in parts" :key="p.id" class="part" :data-extra-part="p.id">
      <button type="button" class="head" :disabled="!p.has" :aria-expanded="p.has && open.has(p.id)" @click="toggle(p.id)">
        <i class="mdi" :class="p.has && open.has(p.id) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
        <span>{{ p.title }}</span>
        <span class="dim">{{ p.summary }}</span>
      </button>
      <div v-if="p.has && open.has(p.id)" class="body" data-extra-body>
        <template v-if="p.id === 'astrology'">
          <template v-if="charts?.some(c => c)">
            <DSegmented v-model="shown" :options="chartTabs" data-chart-tabs />
            <div class="columns" data-chart>
              <div v-if="!chart.length" class="dim">這一組是空的</div>
              <section v-for="s in chart" :key="s.skill">
                <h4 class="skill"><GameIcon class="icon" kind="skill" :id="s.skill" />{{ s.name }}</h4>
                <div v-for="(e, i) in s.effects" :key="i" class="row iconed">
                  <GameIcon class="icon" kind="astro_effect" :id="e.icon" />
                  <div><span>{{ e.name }}</span><small>{{ e.text }}</small></div>
                </div>
              </section>
            </div>
          </template>
          <div v-else class="dim">星盤：{{ chartSummary }}</div>

          <h4>牌組</h4>
          <div v-if="!deck" class="dim">{{ unread('cards') }}</div>
          <div v-else-if="deckEmpty" class="dim">沒有放卡片</div>
          <template v-else>
            <div class="deck" data-deck>
              <div v-for="(c, i) in deck.cards" :key="i" class="card iconed">
                <template v-if="c">
                  <GameIcon class="card-icon" kind="astro_card" :id="c.icon" />
                  <div>
                    <span>{{ c.name }}<b v-if="c.level !== null"> Lv.{{ c.level }}</b><span v-if="c.type" class="dim">・{{ c.type }}</span></span>
                    <small>{{ c.text }}</small>
                  </div>
                </template>
                <span v-else class="dim">空</span>
              </div>
            </div>
            <div v-for="b in deck.bonuses" :key="b" class="row">{{ b }}</div>
            <small v-if="deck.open">有重複的卡片，同類型加成是否成立還沒確認。</small>
          </template>

          <template v-if="deck">
            <h4>{{ deckEmpty ? '卡片等級' : '其他卡片' }}</h4>
            <div v-if="rest" data-cards>
              <div v-for="g in rest" :key="g.type ?? 0" class="row iconed">
                <span v-if="g.name" class="type dim"><GameIcon class="icon" kind="astro_card_type" :id="g.type" />{{ g.name }}</span>
                <div class="chips"><span v-for="c in g.cards" :key="c.id">{{ c.name }} <b>Lv.{{ c.level }}</b></span></div>
              </div>
            </div>
            <div v-else class="dim">遊戲沒有送出這個角色的卡片等級</div>
          </template>
        </template>

        <div v-else-if="p.id === 'traits'" class="traits"><div v-for="t in traits" :key="t.id" class="trait"><GameIcon v-if="t.icon" class="icon" :class="t.icon.kind === 'trait_card' && ['trait-card', `cat-${t.icon.category}`]" :kind="t.icon.kind" :id="t.icon.id" /><span :title="t.name">{{ t.name }}</span><b>Lv.{{ t.rank }}</b></div></div>

        <ColumnList v-else-if="p.id === 'dolls'" :heads="DOLL_HEADS" :rows="dolls!" />

        <template v-else>
          <ColumnList :heads="PET_HEADS" :rows="pets" />
          <small>這是登入時的資料，寵物升級或增加後，要重新登入才會更新。</small>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.part + .part { border-top: 1px solid var(--c-line); }
.head {
    display: flex; align-items: center; gap: var(--space-2); width: 100%;
    padding: var(--space-2) 0; border: 0; background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.head:disabled { cursor: default; }
.head:disabled .mdi { visibility: hidden; }
.head:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.body { padding: 0 0 var(--space-3) var(--space-5); }
.traits { display: grid; grid-template-columns: repeat(auto-fill, 220px); gap: var(--space-1) var(--space-5); }
.trait { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; align-items: center; gap: var(--space-2); }
.trait span { grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.columns { columns: 4 240px; column-gap: var(--space-4); margin: var(--space-2) 0; }
.columns section { break-inside: avoid; padding-bottom: var(--space-3); }
.deck { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: var(--space-2); margin: var(--space-2) 0; }
.card { padding: var(--space-2); border: 1px solid var(--c-line); border-radius: var(--radius); overflow-wrap: anywhere; }
.chips { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-4); }
.iconed { display: flex; align-items: flex-start; gap: var(--space-2); }
.iconed > div { min-width: 0; }
.icon { width: 20px; height: 20px; object-fit: contain; flex: none; }
/* The middle 64x64 of the 80x150 card, framed in the colour of its kind like the skill icons. */
.trait-card { object-view-box: inset(40px 8px 46px 8px); box-sizing: border-box; border: 1px solid; }
.cat-1 { border-color: #d8433f; }
.cat-2 { border-color: #3fc060; }
.cat-3 { border-color: #3f9fe0; }
.card-icon { width: 36px; height: 61px; object-fit: contain; flex: none; }
.skill, .type { display: inline-flex; align-items: center; gap: var(--space-2); white-space: nowrap; }
.type { min-width: 52px; }
.row { padding: 2px 0; overflow-wrap: anywhere; }
.row small, .card small { display: block; }
h4 { margin: var(--space-3) 0 var(--space-1); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
b { font-family: var(--font-num); font-weight: normal; }
.skill { display: flex; margin: 0 0 var(--space-1); color: var(--c-text); }
small, .dim { color: var(--c-text-dim); }
small { font-size: var(--fs-sm); }
</style>
