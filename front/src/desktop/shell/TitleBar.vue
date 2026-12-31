<script setup lang="ts">
import { computed } from 'vue';
import type { sourceState } from '@/protocols';
import { captureStatus } from '@/store';
import { sourceBannerText } from '@/lib/sourceBanner';
import UpdateButton from './UpdateButton.vue';
import { captureView } from './captureView';

const props = withDefaults(defineProps<{
    variant: 'main' | 'chart';
    title?: string;
    connected?: boolean;
    ownerName?: string;
    licenseUser?: string;
    source?: sourceState | null;
}>(), { connected: false, ownerName: '', licenseUser: '', source: null });

const version = __APP_VERSION__;
const logo = "/favicon.ico"; // from public/, so not a bundled asset
const status = computed(() => captureView(props.connected, captureStatus.value));
const replayText = computed(() => sourceBannerText(props.source));
</script>

<template>
  <header class="titlebar">
    <div class="left">
      <img class="logo" :src="logo" alt="" width="16" height="16">
      <span v-if="variant === 'main'" class="name">mogugi <span class="ver">v{{ version }}</span></span>
      <span v-else class="name">{{ title }}</span>
    </div>

    <div class="mid">
      <template v-if="variant === 'main'">
        <span class="dot" :class="status.tone" />
        <span class="status">{{ status.text }}</span>
        <span v-if="ownerName" class="owner">{{ ownerName }}</span>
        <span v-if="licenseUser" class="dim">{{ licenseUser }}</span>
        <span v-if="replayText" class="replay" data-replay-hint>
          <i class="mdi mdi-play-circle-outline" />
          <span class="replay-text" :title="replayText">{{ replayText }}</span>
        </span>
      </template>
    </div>

    <div class="right">
      <UpdateButton v-if="variant === 'main'" />
    </div>
  </header>
</template>

<style scoped>
.titlebar {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    height: 32px;
    padding-left: var(--space-4);
    background: var(--c-bg-deep);
    border-bottom: 1px solid var(--c-line);
    flex: none;
}
.left, .mid, .right { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
.left { flex: none; }
.mid { flex: 1; overflow: hidden; }
.right { flex: none; }
.name { font-size: var(--fs-md); white-space: nowrap; }
.ver { color: var(--c-text-dim); font-size: var(--fs-sm); }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c-text-dim); flex: none; }
.dot.ok { background: var(--c-ok); }
.dot.warn { background: var(--c-warn); }
.dot.err { background: var(--c-err); }
.status, .owner { font-size: var(--fs-sm); white-space: nowrap; }
.dim { color: var(--c-text-dim); font-size: var(--fs-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.replay { display: inline-flex; min-width: 0; align-items: center; gap: var(--space-3); color: var(--c-accent); font-size: var(--fs-sm); }
.replay-text { min-width: 0; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
