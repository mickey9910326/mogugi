<script setup lang="ts">
import { ref } from 'vue';
import ItemIcon from '../../ui/ItemIcon.vue';
import { itemName } from '@/lib/itemName';
import { useRewards, type RewardsInput } from './useRewards';

const props = defineProps<RewardsInput>();
const open = ref(false);

const { party, chests, visible, chestOf, roster, opened, personalSum, winnerText } = useRewards(props);
</script>

<template>
  <div v-if="visible" class="rewards">
    <div class="head" :aria-expanded="open" @click="open = !open">
      <i class="mdi chev" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
      <i class="mdi mdi-treasure-chest chest" title="本場獎勵" />
      <span v-if="party" class="ics" data-party-icons>
        <ItemIcon v-for="(it, i) in party.Items" :key="i" :item-class="it.ItemClass" :count="it.Count" />
      </span>
      <span v-else class="dim">隊伍寶箱：等待中…</span>
      <template v-if="personalSum.length">
        <span class="sep" />
        <span class="ics" data-personal-icons title="個人寶箱合計">
          <ItemIcon v-for="it in personalSum" :key="`${it.cls}:${it.enchant ?? 0}`" :item-class="it.cls" :count="it.count" :enchant="it.enchant" />
        </span>
      </template>
    </div>
    <div v-if="open" class="det">
      <h5>隊伍寶箱</h5>
      <div v-if="party" class="grid">
        <div v-for="(it, i) in party.Items" :key="i" class="cell" data-party-item>
          <ItemIcon :item-class="it.ItemClass" :count="it.Count" />
          <span class="nm" :title="itemName(it.ItemClass)">{{ itemName(it.ItemClass) }}</span>
          <span :class="it.Winner ? 'win' : 'dim'">{{ winnerText(it.Winner) }}</span>
        </div>
      </div>
      <div v-else class="dim">等待中…</div>
      <!-- Dungeons without personal chests (布里萊赫) would list everyone as not opened. -->
      <template v-if="chests.length">
      <h5>個人寶箱 · {{ opened }} / {{ roster.length }} 人開了</h5>
      <div class="grid wide">
      <div v-for="p in roster" :key="p.id" class="cell">
        <span class="who">{{ p.name }}</span>
        <span v-if="chestOf(p.id)" class="ics">
          <template v-for="(it, i) in chestOf(p.id)!.Items" :key="i">
            <ItemIcon :item-class="it.ItemClass" :count="it.Count" :enchant="it.Enchant" />
          </template>
        </span>
        <span v-else class="dim">還沒開箱</span>
      </div>
      </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.rewards { background: var(--c-surface); }
.head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); cursor: pointer; }
.chev { flex: none; margin-right: calc(-1 * var(--space-2)); color: var(--c-text-dim); }
.chest { flex: none; font-size: 18px; color: var(--c-accent); }
.sep { width: 1px; height: 16px; background: var(--c-line); }
.dim { color: var(--c-text-dim); font-size: 12px; }
.det { padding: 0 var(--space-3) var(--space-2) calc(var(--space-3) + 22px); font-size: 12px; }
h5 { margin: 4px 0 2px; font-size: 12px; color: var(--c-text-dim); font-weight: normal; }
/* Several items per line keeps the expanded block short. */
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 2px 16px; }
.grid.wide { grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
.cell { display: flex; align-items: center; gap: 8px; min-width: 0; height: 24px; }
.nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.win, .dim { flex: none; }
.win { color: var(--c-text); }
.who { flex: none; width: 7em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ics { display: flex; align-items: center; gap: 9px; }
</style>
