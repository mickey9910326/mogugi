<script setup lang="ts">
import { useStatInfo, type StatInfoProps } from './useStatInfo';

const props = defineProps<StatInfoProps>();
const emit = defineEmits<{ copy: [text: string] }>();
const { critCap, lines, groups, others, othersOpen, capsUnknown, menu } = useStatInfo(props, text => emit('copy', text));
</script>

<template>
  <div>
    <div v-if="warning" class="warn" data-gear-warning>{{ warning }}</div>
    <div v-if="loading" class="note">讀取遊戲資料中</div>
    <dl v-for="(g, i) in groups" :key="i" class="group">
      <div v-for="s in g" :key="s.key" class="row" :data-stat="s.key" @contextmenu="menu($event, s)">
        <dt class="lab">{{ s.label }}</dt>
        <dd>
          <span v-if="s.key === 'critRate' && critCap" class="partial cap" data-crit>{{ critCap }}</span>
          <span v-if="s.partial" class="partial">{{ s.partial }}</span> <span data-value>{{ s.value }}</span>
        </dd>
      </div>
    </dl>
    <dl v-if="finalDamage.length" class="group" data-final-damage>
      <div v-for="s in finalDamage" :key="s.label" class="row" @contextmenu="menu($event, s)">
        <dt class="lab">{{ s.label }}</dt>
        <dd>{{ s.value }}</dd>
      </div>
    </dl>
    <template v-if="others.length">
      <button type="button" class="fold" data-other-stats :aria-expanded="othersOpen" @click="othersOpen = !othersOpen">
        <i class="mdi" :class="othersOpen ? 'mdi-chevron-down' : 'mdi-chevron-right'" />其他素質（{{ others.length }} 項）
      </button>
      <dl v-if="othersOpen" class="group">
        <div v-for="s in lines(others)" :key="s.key" class="row" :data-stat="s.key" @contextmenu="menu($event, s)">
          <dt class="lab">{{ s.label }}</dt>
          <dd><span v-if="s.partial" class="partial">{{ s.partial }}</span> <span data-value>{{ s.value }}</span></dd>
        </div>
      </dl>
    </template>
    <div class="note" data-stat-note>
      遊戲改版後可能失真<template v-if="version">（遊戲資料 v{{ version }}）</template><template v-if="capsUnknown">。素質上限未知</template>
    </div>
  </div>
</template>

<style scoped>
.group { margin: var(--space-3) 0 0; border-top: 1px solid var(--c-line); padding-top: var(--space-2); }
.group:first-of-type { margin-top: 0; border-top: 0; padding-top: 0; }
.row { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) var(--space-2); }
dd { margin: 0; font-family: var(--font-num); text-align: right; }
/* Beside the groups, so it lines up with their rows. */
.fold {
    display: flex; align-items: center; gap: var(--space-2); width: 100%;
    margin-top: var(--space-3); padding: var(--space-2) var(--space-2) 0;
    border: 0; border-top: 1px solid var(--c-line); background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.fold:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.fold + .group { margin-top: 0; border-top: 0; }
.lab { color: var(--c-text-dim); }
.note { margin-top: var(--space-3); font-size: var(--fs-sm); color: var(--c-text-dim); }
.cap { margin-right: var(--space-2); font-family: var(--font-ui); }
.partial { font-size: var(--fs-xs); color: var(--c-text-dim); }
.warn { margin-bottom: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); overflow-wrap: anywhere; }
</style>
