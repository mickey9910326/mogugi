<script setup lang="ts">
import DiscordIcon from '../../ui/DiscordIcon.vue';
import DButton from '../../ui/DButton.vue';
import { DISCORD_URL, useAbout } from './useAbout';

const version = __APP_VERSION__;
const { status, checking, checkNow, discordCopied, shareDiscord, openLicenses, openSource, versionMenu, discordMenu } = useAbout();
</script>

<template>
  <div class="about-tab">
    <section class="about" data-about>
      <h2>關於</h2>
      <div class="title" data-version @contextmenu="versionMenu($event, version)">
        mogugi <span class="ver">v{{ version }}</span>
      </div>

      <div class="versions" data-versions>
        <div v-if="status" data-app-version>程式版本 v{{ status.current.app }}</div>
        <div v-if="status" data-data-version>{{ status.current.dataSource ? `遊戲資料 ${status.current.dataSource}` : '遊戲資料缺少' }}</div>
        <div v-if="status?.state === 'disabled'" class="dim" data-update-disabled>開發版，不檢查更新</div>
        <DButton v-else-if="status" data-check-update :disabled="checking" @click="checkNow">檢查更新</DButton>
      </div>

      <div class="credit">
        <div class="lang">中文</div>
        <p>本專案 fork 自 <strong>prilus/dilmatulgi</strong>，並在其基礎上進行二次開發。</p>
        <p class="dim">在此感謝原作者 prilus。</p>
      </div>
      <div class="credit">
        <div class="lang">English</div>
        <p>This project is forked from <strong>prilus/dilmatulgi</strong> and further developed on top of it.</p>
        <p class="dim">Thanks to the original author, prilus.</p>
      </div>

      <div class="star">
        <div>
          <div class="ask">路過的好心人，賞顆 ⭐ 吧！</div>
          <div class="dim">給星星的都會開到月餅捲！</div>
        </div>
        <DButton data-star @click="openSource">到 GitHub 給 Star</DButton>
      </div>
      <div class="row" @contextmenu="discordMenu">
        <DButton data-discord :title="DISCORD_URL" @click="shareDiscord">
          <DiscordIcon />
          {{ discordCopied ? '已複製連結' : '分享 Discord 連結' }}
        </DButton>
        <DButton data-source @click="openSource">原始碼</DButton>
        <DButton data-licenses @click="openLicenses">第三方授權</DButton>
      </div>
    </section>
  </div>
</template>

<style scoped>
.star {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3);
    max-width: 480px; margin-bottom: var(--space-4); padding: var(--space-3) var(--space-4);
    border: 1px solid rgb(232 163 61 / 40%); border-radius: var(--radius); background: rgb(232 163 61 / 8%);
}
.ask { color: var(--c-number); font-weight: 700; }
.about-tab { height: 100%; overflow-y: auto; padding: var(--space-4) var(--space-5); scrollbar-gutter: stable; }
.about { max-width: 640px; }
.about h2 { margin: 0 0 var(--space-3); font-size: var(--fs-lg); }
.title { margin-bottom: var(--space-4); font-size: var(--fs-lg); }
.ver { color: var(--c-text-dim); font-size: var(--fs-sm); }
.versions { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); margin-bottom: var(--space-4); font-size: var(--fs-md); }
.credit { margin-bottom: var(--space-4); font-size: var(--fs-md); }
.credit p { margin: var(--space-2) 0; }
.lang { color: var(--c-text-dim); font-size: var(--fs-sm); }
.dim { color: var(--c-text-dim); font-size: var(--fs-sm); }
.row { display: flex; gap: var(--space-2); margin-top: var(--space-3); }
</style>
