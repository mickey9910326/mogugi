<script setup lang="ts">
import { humanReadableBytes } from '@/lib/battleFilter';
import DAlert from '../../ui/DAlert.vue';
import DButton from '../../ui/DButton.vue';
import DDialog from '../../ui/DDialog.vue';
import DIconButton from '../../ui/DIconButton.vue';
import DSegmented from '../../ui/DSegmented.vue';
import { setTabLabelMode, TAB_LABEL_OPTIONS, tabLabelMode } from '../../tabLabelMode';
import DSwitch from '../../ui/DSwitch.vue';
import DTextField from '../../ui/DTextField.vue';
import { useSession } from '../../session';
import AboutSection from './AboutSection.vue';
import { useSettings } from './useSettings';

const session = useSession();
const {
    desktop, cfgPath, file, draft, portText, memText, loadError, fetchError, saveError, savedHints,
    saving, portError, memError, canSave, showSaved, save, switching, switchError, switchDps,
    effectiveLan, lanUrls, url, copy, urlCopied, copyUrl, openBrowser, openCfg, revealCfg, openLogs,
    usage, armed, clearKind, chatConfirm, confirmChatClear, packing, pack, pathMenu, lanMenu, urlMenu,
} = useSettings();
</script>

<template>
  <div class="settings">
    <section>
      <h2>應用程式</h2>
      <div class="meta cfg-row" data-path @contextmenu="pathMenu">
        <span class="cfg-text">設定檔：{{ cfgPath || '讀取中' }}</span>
        <template v-if="desktop">
          <DIconButton icon="mdi-file-cog-outline" title="開啟設定檔" @click="openCfg" />
          <DIconButton icon="mdi-folder-open-outline" title="開啟設定檔資料夾" @click="revealCfg" />
        </template>
      </div>
      <DAlert v-if="loadError" kind="warn">{{ loadError }}</DAlert>
      <DAlert v-if="fetchError" kind="error">{{ fetchError }}</DAlert>

      <template v-if="file">
        <div class="opt" data-memory>
          <div class="label">保留的戰鬥資料量</div>
          <div class="mem-row">
            <DTextField v-model="memText" type="number" class="mem-field" min="50" max="1000" step="10" :error="memError || undefined" />
            <span class="unit">MB</span>
          </div>
          <div class="hint">約略值，不是 mogugi 的總記憶體用量。超過時從最舊的一場戰鬥開始移除，調小可以省記憶體。白名單副本另有紀錄可查。</div>
        </div>

        <div class="opt">
          <DSwitch v-model="draft.autoPort" data-autoport label="自動切換 port" />
          <div class="hint">port 被占用時自動往後找（8030 到 8040），並偵測已開啟的 mogugi。下次啟動生效。</div>
        </div>
        <div class="opt" data-port>
          <DTextField
            v-model="portText"
            type="number"
            class="port-field"
            :disabled="draft.autoPort"
            :error="portError ?? undefined"
            :hint="draft.autoPort ? '自動切換 port 開啟時此設定無效' : '網頁使用的 port；想同時使用不同家 DPS Meter 可以修改，建議 8030 到 8040。重啟後生效。'"
          />
        </div>
      </template>
    </section>

    <section data-tab-labels>
      <h2>介面</h2>
      <div class="label">分頁顯示</div>
      <DSegmented data-tab-label-mode :model-value="tabLabelMode" :options="TAB_LABEL_OPTIONS" @update:model-value="setTabLabelMode" />
      <div class="hint">上方分頁列顯示文字、ICON，或兩者都顯示。立即生效。</div>
    </section>

    <section v-if="file" data-web-block>
      <h2>網頁版UI設定</h2>
      <div class="label">是否使用網頁版UI</div>
      <DSegmented
        data-dps
        :model-value="file.dpsDisplay ?? 'desktop'"
        :disabled="switching"
        :options="[{ value: 'desktop', label: '否' }, { value: 'web', label: '是' }]"
        @update:model-value="switchDps"
      />
      <div class="hint" data-dps-hint>是：另外在瀏覽器顯示 DPS，主視窗照常可用。立即生效。</div>
      <div v-if="switchError" class="err">{{ switchError }}</div>

      <div class="opt">
        <DSwitch v-model="draft.autoOpenBrowser" data-autobrowser label="啟動時自動開啟瀏覽器" />
        <div class="hint">下次啟動生效。</div>
      </div>

      <div class="opt">
        <DSwitch v-model="draft.autoCheckUpdate" data-autoupdate label="自動檢查更新" />
        <div class="hint">啟動後與每小時檢查一次新版本。儲存後約 1 分鐘內生效。</div>
      </div>

      <div class="label">網頁版 URL</div>
      <div class="row" @contextmenu="urlMenu">
        <span class="url" data-url>{{ url }}</span>
        <DButton v-if="desktop" data-open @click="openBrowser">開啟</DButton>
        <DButton data-copy-url @click="copyUrl">{{ urlCopied ? '已複製' : '複製' }}</DButton>
      </div>

      <div class="opt">
        <DSwitch v-model="draft.allowLan" data-lan label="允許區網連線" />
        <div class="hint">允許同一區網的其他裝置連到網頁版。重啟後生效。</div>
      </div>

      <div class="label">區網連線 URL</div>
      <template v-if="effectiveLan && lanUrls.length">
        <div v-for="u in lanUrls" :key="u" class="row lan-row" data-lan-url @contextmenu="lanMenu($event, u)">
          <span class="url">{{ u }}</span>
          <DIconButton icon="mdi-content-copy" title="複製" @click="copy(u)" />
        </div>
      </template>
      <div v-else-if="effectiveLan" class="hint" data-lan-hint>找不到區網 IPv4 位址</div>
      <div v-else class="hint" data-lan-hint>需開啟允許區網連線並重新啟動</div>
    </section>

    <section v-if="file" data-log-block>
      <h2>LOG 設定</h2>
      <div class="row">
        <DButton v-if="desktop" data-open-logs @click="openLogs">開啟LOG資料夾</DButton>
      </div>

      <div class="opt">
        <DSwitch v-model="draft.savePcapng" data-pcap label="保存封包原始紀錄（pcapng）" />
        <div class="hint">pcapng 檔可用於其他家 DPS Meter 還原；會隨時間變大。重新啟動 mogugi 後生效。</div>
      </div>
      <div class="opt">
        <DSwitch v-model="draft.savePacketLog" data-save-log label="保存LOG" />
        <div class="hint">保存整個工作階段的事件紀錄（packet_log），供除錯使用，檔案可能很大。文字 LOG 一律保存。重新啟動 mogugi 後生效。</div>
      </div>

      <div class="opt">
        <div class="row">
          <DButton data-pack :loading="packing" @click="pack">打包當前LOG</DButton>
        </div>
        <div class="hint">用此功能打包除錯資訊給開發者</div>
      </div>

      <div class="row usage">
        <span class="usage-label">LOG 使用空間</span>
        <span class="usage-val" data-log-usage>{{ humanReadableBytes(usage.logBytes) }}</span>
        <DButton data-clear-log @click="clearKind('log')">{{ armed === 'log' ? '確認清除' : '清除LOG' }}</DButton>
      </div>
      <div class="row usage">
        <span class="usage-label">原始紀錄使用空間</span>
        <span class="usage-val" data-pcap-usage>{{ humanReadableBytes(usage.pcapBytes) }}</span>
        <DButton data-clear-pcap @click="clearKind('pcap')">{{ armed === 'pcap' ? '確認清除' : '清除原始紀錄' }}</DButton>
      </div>
      <div class="row usage">
        <span class="usage-label">對話紀錄使用空間</span>
        <span class="usage-val" data-chat-usage>{{ humanReadableBytes(usage.chatBytes) }}</span>
        <DButton data-clear-chat @click="chatConfirm = true">清除對話紀錄</DButton>
      </div>
      <DDialog v-model="chatConfirm" title="清除對話紀錄">
        <p class="confirm-text">對話紀錄是你的聊天與公告紀錄，清除後無法復原。</p>
        <template #actions>
          <DButton data-chat-cancel @click="chatConfirm = false">取消</DButton>
          <DButton variant="primary" data-chat-confirm @click="confirmChatClear">清除</DButton>
        </template>
      </DDialog>
    </section>

    <section v-if="file">
      <div class="actions">
        <DButton variant="primary" data-save :disabled="!canSave" :loading="saving" @click="save">儲存</DButton>
        <span v-if="saveError" class="err">{{ saveError }}</span>
      </div>
      <div v-if="showSaved" class="saved" data-saved>
        <div>已儲存。</div>
        <div v-for="(h, i) in savedHints" :key="i" class="hint">{{ h }}</div>
      </div>
    </section>

    <AboutSection :connected="session.connected.value" />
  </div>
</template>

<style scoped>
.settings { height: 100%; overflow-y: auto; padding: var(--space-4) var(--space-5); scrollbar-gutter: stable; }
section { max-width: 640px; margin-bottom: var(--space-5); padding-bottom: var(--space-4); border-bottom: 1px solid var(--c-line); }
h2 { margin: 0 0 var(--space-3); font-size: var(--fs-lg); }
.meta { margin-bottom: var(--space-3); color: var(--c-text-dim); font-size: var(--fs-sm); word-break: break-all; }
.cfg-row { display: flex; align-items: center; gap: var(--space-2); }
.cfg-text { flex: 1; min-width: 0; }
.lan-row { margin-top: var(--space-2); }
.confirm-text { margin: 0; }
.usage { margin-top: var(--space-3); }
.usage-label { min-width: 140px; font-size: var(--fs-md); }
.usage-val { min-width: 90px; font-family: var(--font-num); font-size: var(--fs-md); }
.label { margin: var(--space-3) 0 var(--space-2); font-size: var(--fs-md); }
.opt { margin-top: var(--space-3); }
.hint { color: var(--c-text-dim); font-size: var(--fs-xs); }
.err { color: var(--c-err); font-size: var(--fs-sm); }
.mem-row { display: flex; align-items: flex-start; gap: var(--space-2); }
.mem-field { width: 160px; }
.unit { line-height: var(--row-h); color: var(--c-text-dim); font-size: var(--fs-md); }
.port-field { max-width: 320px; }
.actions { display: flex; align-items: center; gap: var(--space-4); margin-top: var(--space-4); }
.saved { margin-top: var(--space-3); font-size: var(--fs-sm); }
.row { display: flex; align-items: center; gap: var(--space-3); }
.url { flex: 1; min-width: 0; padding: 0 var(--space-3); border: 1px solid var(--c-line); border-radius: var(--radius); background: var(--c-bg-deep); font-family: var(--font-num); font-size: var(--fs-md); line-height: var(--row-h); }
</style>
