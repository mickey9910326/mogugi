<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ChatHit } from '@/lib/chatApi';
import { badgeWidth, type ChatRow } from '@/lib/chatDisplay';
import { classify } from '@/lib/chatKinds';
import DButton from '../../ui/DButton.vue';
import DSegmented from '../../ui/DSegmented.vue';
import DSelect from '../../ui/DSelect.vue';
import DTextField from '../../ui/DTextField.vue';
import DVirtualList from '../../ui/DVirtualList.vue';
import ChatContribute from './ChatContribute.vue';
import ChatFilterBar from './ChatFilterBar.vue';
import ChatKindSettings from './ChatKindSettings.vue';
import ChatMessageRow from './ChatMessageRow.vue';
import { mmdd, monthOf, SCOPES, useChat } from './useChat';

const ROW_H = 24;

const vlist = ref<{ scrollToIndex(i: number): void }>();
const chat = useChat({ scrollToIndex: i => vlist.value?.scrollToIndex(i) });
const {
    replaying, today, visibility, setVisibility, toggleKind, curDate, error, dayList, followable, kindCounts,
    group, sub, q, who, scope, rangeFrom, rangeTo, dayItems, shown, crossSearch, hits, badgeKinds, searching,
    follow, pending, flashAt, liveText, toBottom, pickDay,
} = chat;
const settingsOpen = ref(false);
const badgeW = computed(() => badgeWidth(badgeKinds.value));

function onScroll(ev: Event) {
    const el = ev.target as HTMLElement;
    chat.setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 4);
}
function jumpTo(hit: ChatHit) {
    if (window.getSelection()?.toString()) return; // drag-selecting text, not a click
    void chat.jumpTo(hit);
}

const hitDate = (h: ChatHit) => mmdd(h.date);
const hitRow = (h: ChatHit): ChatRow => ({ e: h.event, kind: classify(h.event), index: h.index });
</script>

<template>
  <div class="chat">
    <aside class="side" data-side>
      <div class="days">
        <div v-if="replaying" class="replaying">重播中</div>
        <template v-else>
          <template v-for="(d, i) in dayList" :key="d.date">
            <div v-if="i === 0 || monthOf(dayList[i - 1].date) !== monthOf(d.date)" class="m">{{ monthOf(d.date) }}</div>
            <div class="d" :class="{ on: d.date === curDate }" :data-day="d.date" @click="pickDay(d.date)">
              <span>{{ mmdd(d.date) }}{{ d.date === today ? '（今天）' : '' }}</span>
            </div>
          </template>
        </template>
      </div>
      <ChatContribute />
    </aside>

    <div class="main">
      <div class="toolbar">
        <DTextField v-model="q" class="search" clearable placeholder="搜尋訊息…" data-search />
        <DSegmented v-model="scope" :options="SCOPES" :disabled="replaying" data-scope />
        <span v-if="scope === 'range' && !replaying" class="range">
          <DSelect v-model="rangeFrom" class="w-date" :items="dayItems" aria-label="起始日期" />到
          <DSelect v-model="rangeTo" class="w-date" :items="dayItems" aria-label="結束日期" />
        </span>
        <span v-if="who" class="namef" data-name-filter>只看：{{ who }} <b data-name-clear @click="who = ''">✕</b></span>
        <span class="live" :class="{ off: !followable || !follow }">{{ liveText }}</span>
        <DButton size="sm" data-settings @click="settingsOpen = true"><i class="mdi mdi-cog-outline" /> 分頁設定</DButton>
      </div>

      <ChatFilterBar
        v-model:group="group" v-model:sub="sub" :visibility="visibility" :kind-counts="kindCounts"
        @toggle="toggleKind" @reset="setVisibility({})"
      />

      <div class="body" :style="{ '--badge-w': badgeW }" data-body>
        <template v-if="crossSearch">
          <div class="shead">
            在{{ scope === 'all' ? '全部日期' : '選定範圍' }}裡找到 {{ hits.length }} 則，新的在上面；點一則跳到那天的那個位置。數量多時只先列前 500 則。
          </div>
          <div v-if="searching" class="empty">搜尋中…</div>
          <div v-else-if="!hits.length" class="empty">沒有符合的訊息</div>
          <DVirtualList v-else :items="hits" :item-height="ROW_H" class="list">
            <template #default="{ item }">
              <ChatMessageRow :row="hitRow(item)" :q="q" hit :date="hitDate(item)" @name="who = $event" @click="jumpTo(item)" />
            </template>
          </DVirtualList>
        </template>
        <template v-else>
          <div v-if="error" class="empty" data-error>{{ error }}</div>
          <div v-else-if="!shown.length" class="empty">沒有符合的訊息</div>
          <DVirtualList v-else ref="vlist" :items="shown" :item-height="ROW_H" class="list" @scroll.passive="onScroll">
            <template #default="{ item, index }">
              <ChatMessageRow :row="item" :q="q" :flash="index === flashAt" @name="who = $event" />
            </template>
          </DVirtualList>
          <button v-if="followable && !follow && shown.length" type="button" class="jump" data-jump @click="toBottom">
            ▼ 回到最新<template v-if="pending">（{{ pending }} 則新訊息）</template>
          </button>
        </template>
      </div>
    </div>

    <ChatKindSettings v-model="settingsOpen" :visibility="visibility" :kind-counts="kindCounts" @toggle="toggleKind" @reset="setVisibility({})" />
  </div>
</template>

<style scoped>
.chat { display: flex; height: 100%; min-height: 0; }
.side { width: 160px; flex: none; border-right: 1px solid var(--c-line); background: var(--c-bg-deep); display: flex; flex-direction: column; min-height: 0; }
.days { flex: 1; min-height: 0; overflow: auto; }
.side .m { padding: 8px 12px 2px; font-size: 11px; color: var(--c-text-dim); }
.side .d { padding: 6px 12px; font-size: var(--fs-md); color: var(--c-text-dim); cursor: pointer; border-left: 2px solid transparent; }
.side .d:hover { color: var(--c-text); }
.side .d.on { background: var(--c-surface); color: var(--c-text); border-left-color: var(--c-accent); }
.replaying { padding: 12px; color: var(--c-accent); font-size: var(--fs-md); }
.main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.toolbar { display: flex; gap: var(--space-3); padding: var(--space-3) var(--space-4) var(--space-2); align-items: center; flex-wrap: wrap; }
.search { width: 240px; }
.range { display: inline-flex; gap: 4px; align-items: center; font-size: var(--fs-sm); color: var(--c-text-dim); }
.w-date { width: 120px; }
.namef { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); border: 1px solid var(--c-share); color: var(--c-share); border-radius: 11px; padding: 2px 8px; }
.namef b { cursor: pointer; font-weight: normal; }
.live { margin-left: auto; font-size: var(--fs-sm); color: var(--c-ok); }
.live.off { color: var(--c-text-dim); }
.body { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; border-top: 1px solid var(--c-line); }
.list { flex: 1; }
.shead { padding: 6px var(--space-4); font-size: var(--fs-sm); color: var(--c-text-dim); border-bottom: 1px solid var(--c-line); background: var(--c-bg-deep); }
.empty { padding: 40px; text-align: center; color: var(--c-text-dim); }
.jump {
    position: absolute; right: 24px; bottom: 12px; background: var(--c-accent); color: #1a1205; border: 0;
    border-radius: 14px; padding: 5px 14px; cursor: pointer; font: inherit; font-size: var(--fs-sm); box-shadow: 0 2px 8px #0008;
}
</style>
