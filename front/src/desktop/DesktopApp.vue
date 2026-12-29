<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { installIconFallback } from '@/lib/iconFallback';
import DAlert from './ui/DAlert.vue';
import DButton from './ui/DButton.vue';
import DToast from './ui/DToast.vue';
import DContextMenu from './ui/DContextMenu.vue';
import TitleBar from './shell/TitleBar.vue';
import TabBar from './shell/TabBar.vue';
import Notices from './shell/Notices.vue';
import LicenseScreen from './shell/LicenseScreen.vue';
import { PINNED_TABS, TABS } from './tabs/registry';
import { tabLabelMode } from './tabLabelMode';
import { startChartHub } from './windows/chartHub';
import { useDesktopApp } from './useDesktopApp';

const all = [...TABS, ...PINNED_TABS];
const { phase, errorMsg, licenseUser, session, tab, checkLicense } = useDesktopApp({ tabs: all.map(t => t.id), startCharts: startChartHub });
const current = computed(() => all.find(t => t.id === tab.value) ?? TABS[0]);

let removeFallback: (() => void) | undefined;
onMounted(() => { removeFallback = installIconFallback(); });
onBeforeUnmount(() => removeFallback?.());
</script>

<template>
  <div class="desktop-app">
    <template v-if="phase === 'ready' && session">
      <TitleBar
        variant="main"
        :connected="session.connected.value"
        :owner-name="session.ownerName.value"
        :license-user="licenseUser"
        :source="session.source.value"
      />
      <Notices :session="session" />
      <TabBar v-model="tab" :tabs="TABS" :pinned="PINNED_TABS" :mode="tabLabelMode" />
      <main class="content">
        <KeepAlive>
          <component :is="current.component" :key="current.id" />
        </KeepAlive>
      </main>
    </template>
    <template v-else-if="phase === 'license'">
      <TitleBar variant="chart" title="mogugi" />
      <LicenseScreen @activated="checkLicense" />
    </template>
    <template v-else-if="phase === 'error'">
      <TitleBar variant="chart" title="mogugi" />
      <div class="boot-error" data-boot-error>
        <DAlert kind="error">{{ errorMsg }}</DAlert>
        <DButton variant="primary" data-retry @click="checkLicense">重試</DButton>
      </div>
    </template>
    <DToast />
    <DContextMenu />
  </div>
</template>

<style scoped>
.desktop-app { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.boot-error { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); margin: auto; max-width: 420px; padding: var(--space-5); }
/* Once the page scrolls, Chromium keeps LCD text in the scrolled layer only over an opaque
   background painted with the contents (local); without it the text turns grayscale and thin. */
.content { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; background: var(--c-bg); background-attachment: local; }
</style>
