<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { BattleRow } from '@/lib/battleFilter';
import { arcanaIconUrl, arcanaTitle } from '@/lib/arcana';
import { humanReadableNumber } from '@/lib/util';
import { partyShare } from '@/lib/battleRecordsView';
import ItemIcon from '../../ui/ItemIcon.vue';
import DButton from '../../ui/DButton.vue';
import DTextarea from '../../ui/DTextarea.vue';
import { detailLines } from './recordCells';

// Expanded row: a line per player with damage and chests, and the per-file note.
const props = defineProps<{ row: BattleRow; draft?: string }>();
const emit = defineEmits<{ 'update:draft': [value: string]; save: [note: string]; copyGear: []; openGear: [] }>();

const detail = computed(() => detailLines(props.row));
const saved = computed(() => props.row.note ?? '');
const text = ref(props.draft ?? saved.value);
watch(() => props.draft, v => { if (v !== undefined && v !== text.value) text.value = v; });
watch(text, v => emit('update:draft', v));
const dirty = computed(() => text.value !== saved.value);
</script>

<template>
  <div class="detail">
    <table v-if="detail.lines.length" class="party">
      <thead>
        <tr>
          <th>隊友</th>
          <template v-if="row.players?.length">
            <th>秘法</th><th class="r">傷害</th><th class="r">DPS</th><th class="r">活躍 DPS</th><th class="r">佔比</th>
          </template>
          <template v-if="row.rewards"><th class="chest">隊伍寶箱</th><th class="chest">{{ detail.ownTitle }}</th></template>
        </tr>
      </thead>
      <tbody>
        <tr v-for="l in detail.lines" :key="l.key">
          <td>{{ l.name }}</td>
          <template v-if="l.player">
            <td>
              <img v-if="l.player.Arcana" width="18" height="18" :src="arcanaIconUrl(l.player.Arcana)" :title="arcanaTitle(l.player.Arcana)">
              <template v-else>-</template>
            </td>
            <td class="r">{{ humanReadableNumber(l.player.Damage) }}</td>
            <td class="r">{{ humanReadableNumber(l.player.Dps) }}</td>
            <td class="r">{{ l.player.ActiveDps ? humanReadableNumber(l.player.ActiveDps) : '-' }}</td>
            <td class="r">{{ partyShare(row, l.player) }}</td>
          </template>
          <td v-else-if="row.players?.length" colspan="5" />
          <template v-if="row.rewards">
            <td v-for="(items, i) in [l.party, l.own]" :key="i" class="chest">
              <span v-if="items.length" class="items">
                <ItemIcon v-for="(it, j) in items" :key="j" :item-class="it.ItemClass" :count="it.Count" :enchant="it.Enchant" />
              </span>
              <span v-else class="dim">{{ i === 1 && l.unseen ? '沒看到開箱' : '—' }}</span>
            </td>
          </template>
        </tr>
      </tbody>
    </table>
    <div v-if="!row.rewards" class="dim">{{ row.players?.length ? '' : '此紀錄沒有隊伍資料，也' }}沒有獎勵紀錄</div>
    <div class="note">
      <DTextarea v-model="text" :rows="2" placeholder="筆記" aria-label="筆記" />
      <div class="buttons">
        <DButton size="sm" data-save-note :disabled="!dirty" @click="emit('save', text)">儲存筆記</DButton>
        <template v-if="row.gearAt">
          <DButton size="sm" data-copy-gear title="進場時的裝備" @click="emit('copyGear')">複製裝備代碼</DButton>
          <DButton size="sm" data-open-gear title="進場時的裝備" @click="emit('openGear')">在網頁開啟裝備</DButton>
        </template>
        <span v-else class="dim" data-no-gear>這場沒有存到裝備</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.detail { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-3); padding: var(--space-3) var(--space-2); font-size: var(--fs-sm); }
.party { border-collapse: collapse; }
.party th, .party td { padding: var(--space-1) var(--space-4); text-align: left; }
.party tbody tr + tr td { border-top: 1px solid var(--c-line); }
.party th { color: var(--c-text-dim); font-weight: normal; }
.party .r { text-align: right; }
.party .chest { border-left: 1px solid var(--c-line); }
.party img { vertical-align: middle; }
.dim { color: var(--c-text-dim); }
.items { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; padding: 3px 0; }
.buttons { display: flex; align-items: center; font-size: var(--fs-sm); flex-wrap: wrap; gap: var(--space-2); }
.note { display: flex; flex-direction: column; gap: var(--space-2); width: 100%; max-width: 420px; }
</style>
