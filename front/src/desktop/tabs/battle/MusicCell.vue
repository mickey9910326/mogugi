<script setup lang="ts">
import { computed } from 'vue';
import type { MusicBuffCell } from '@/lib/musicBuff';
import { ccIconUrl } from '@/lib/util';
import { musicTip, musicValueText } from './musicText';

// Presentation only: `cell` already carries every field to render.
const props = withDefaults(defineProps<{
    cell: MusicBuffCell;
    compact?: boolean;
    /** Fight-start second; value ranges print relative to it. */
    origin?: number;
    /** A 聖詠者 row: the gaps are the teammates' songs, so the jab goes to them. */
    bard?: boolean;
}>(), { origin: 0, bard: false });

const present = computed(() => props.cell.kind === 'present');
const iconUrl = computed(() => props.cell.kind === 'present' ? ccIconUrl('', props.cell.ccId) : '');
const songChanged = computed(() => props.cell.kind === 'present' && props.cell.songChanged);
const dim = computed(() => props.cell.kind === 'present' && !props.cell.isOn);

const valueText = computed(() => musicValueText(props.cell));
const tip = computed(() => musicTip(props.cell, props.origin, props.bard));
</script>

<template>
  <span class="music" :class="{ compact }" :title="tip">
    <span v-if="!present" class="empty">—</span>
    <span v-else class="cell" :class="{ dim }">
      <span v-if="songChanged" class="chg">→</span>
      <img :src="iconUrl" width="16" height="16" class="icon" alt="">
      <span v-if="!compact" class="value">{{ valueText }}</span>
    </span>
  </span>
</template>

<style scoped>
.music {
    display: flex;
    align-items: center;
    flex: none;
    width: var(--music-w, 128px);
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.music.compact { width: 24px; }
.empty { color: var(--c-text-dim); opacity: 0.6; }
.cell { display: inline-flex; align-items: center; gap: var(--space-2); min-width: 0; }
.cell.dim { opacity: 0.45; }
.chg { color: var(--c-text-dim); }
.icon { border-radius: 2px; flex: none; }
.value { font-size: var(--fs-sm); overflow: hidden; text-overflow: ellipsis; }
</style>
