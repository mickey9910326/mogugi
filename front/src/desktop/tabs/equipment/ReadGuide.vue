<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ReadItem } from '@/lib/gearReads';

// The records that go into the code: how each is read, and when it was.
const props = defineProps<{ items: ReadItem[]; replay: boolean }>();

const ICON = { read: 'mdi-check', none: 'mdi-check', missing: 'mdi-circle-outline', failed: 'mdi-alert-outline' };
const STATE = { read: '已讀到', none: '已讀到', missing: '還沒讀到', failed: '讀不到' };

const isRead = (i: ReadItem) => i.state === 'read' || i.state === 'none';

const done = computed(() => props.items.every(i => i.state !== 'missing' || i.optional));
const summary = computed(() => {
    const items = props.items.filter(i => !i.optional);
    const read = items.filter(isRead).length;
    const failed = items.filter(i => i.state === 'failed').length;
    if (read === items.length) return '全部讀到了';
    return `讀到 ${read}／${items.length} 項${failed ? `，${failed} 項這一版讀不到` : ''}`;
});

// A replay cannot be completed, so it does not ask for it.
const settled = computed(() => done.value || props.replay);
const open = ref(!settled.value);
watch(settled, v => { open.value = !v; });
</script>

<template>
  <section class="guide" data-read-guide>
    <button type="button" class="head" :aria-expanded="open" @click="open = !open">
      <i class="mdi" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
      <span class="title">裝備讀取流程</span>
      <span :class="items.every(i => i.optional || isRead(i)) ? 'read' : 'missing'" data-read-summary>{{ summary }}</span>
    </button>
    <div v-if="open" class="body">
      <p v-if="replay" class="note" data-read-replay>正在重播錄製，沒讀到的項目無法補上。</p>
      <p v-else class="note" data-read-how>先開 mogugi，再開遊戲登入（遊戲已經開著就關掉再登入），然後進一次自己的農場，就會全部讀到。</p>
      <div class="wide">
        <table>
          <thead>
            <tr><th /><th>項目</th><th v-if="!replay">偵測方式</th><th>偵測時間</th><th>備註</th></tr>
          </thead>
          <tbody>
            <tr v-for="it in items" :key="it.id" :data-read-item="it.id" :data-state="it.state">
              <td><i class="mdi" :class="[ICON[it.state], it.optional && it.state === 'missing' ? 'none' : it.state]" role="img" :aria-label="STATE[it.state]" /></td>
              <td>{{ it.label }}</td>
              <td v-if="!replay" class="dim">{{ it.method }}</td>
              <td class="time">{{ it.time || '—' }}</td>
              <td class="remark" :class="it.optional && it.state === 'missing' ? 'none' : it.state">{{ it.note }}{{ it.optional && it.state === 'missing' ? '（選用）' : '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="items.some(i => i.saved)" class="note" data-read-saved>「上次的紀錄」是之前開 mogugi 時讀到的，讀到新的就會換掉。</p>
      <p v-if="!replay" class="note" data-read-again>
        在遊戲改過額外裝備欄設定或魔法陣，要重開遊戲登入；改過農場擺設，要再進一次農場；寵物升級或增加，要重新登入。
      </p>
    </div>
  </section>
</template>

<style scoped>
.guide { margin-bottom: var(--space-4); border: 1px solid var(--c-line); border-radius: var(--radius); background: var(--c-surface); }
.head {
    display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2) var(--space-3); width: 100%;
    padding: var(--space-3) var(--space-4); border: 0; background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.head:focus-visible { outline: 1px solid var(--c-accent); outline-offset: -1px; }
.title { font-weight: bold; }
.body { padding: 0 var(--space-4) var(--space-4); }
.wide { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--c-line); text-align: left; white-space: nowrap; }
th { color: var(--c-text-dim); font-weight: normal; }
th:first-child, td:first-child { width: 1.2em; padding-left: 0; }
th:last-child, td:last-child { width: 100%; white-space: normal; min-width: 10em; }
.time { font-variant-numeric: tabular-nums; }
.dim, .note { color: var(--c-text-dim); }
.read { color: var(--c-ok); }
.none, .remark.read, .remark.none { color: var(--c-text-dim); }
i.none { color: var(--c-ok); }
[data-state="missing"] i.none { color: var(--c-text-dim); }
.missing, .failed { color: var(--c-warn); }
.note { margin: var(--space-3) 0 0; font-size: var(--fs-sm); }
.note:first-child { margin: 0 0 var(--space-3); }
</style>
