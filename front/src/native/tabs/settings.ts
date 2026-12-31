// The settings tab; the same choices as SettingsTab.vue and AboutSection.vue.
import { computed, watch } from 'vue';
import { useSession } from '@/desktop/session';
import { setTabLabelMode, setTabPlace, TAB_LABEL_OPTIONS, TAB_PLACES, tabLabelMode, tabPlace } from '@/desktop/tabLabelMode';
import { FONT_SIZE_MAX, FONT_SIZE_MIN, FONT_SIZES, setUiFont, setUiFontSize, uiFont, uiFontSize } from '@/desktop/uiFont';
import { NPCAP_URL, useCaptureChecks, useSettings } from '@/desktop/tabs/settings/useSettings';
import { humanReadableBytes } from '@/lib/battleFilter';
import type { LogKind } from '@/lib/logsApi';
import { openExternal } from '@/lib/openExternal';
import { at } from '../menus';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';

export const settings: TabSetup = active => {
    const s = useSettings();
    const session = useSession();
    const { checks } = useCaptureChecks(() => session.connected.value);
    // The tab is kept between switches; sizes may have changed meanwhile.
    watch(active, on => { if (on) void s.refreshUsage(); });

    // Looked up when the tab is first open, as it goes through every font of the system.
    const fonts = computed<string[]>(() => JSON.parse(__host.fonts()));

    publish('settings.page', () => {
        const file = s.file.value;
        const lan = s.effectiveLan.value;
        const u = s.usage.value;
        return {
            loaded: !!file, path: s.cfgPath.value || '讀取中…', loadError: s.loadError.value, fetchError: s.fetchError.value,
            mem: s.memText.value, memError: s.memError.value,
            autoPort: s.draft.autoPort, port: s.portText.value, portError: s.portError.value ?? '',
            fonts: fonts.value, font: fonts.value.indexOf(uiFont.value),
            sizes: FONT_SIZES.map(z => `${z.label} ${z.px}`), size: FONT_SIZES.findIndex(z => z.px === uiFontSize.value), px: uiFontSize.value,
            smaller: uiFontSize.value > FONT_SIZE_MIN, larger: uiFontSize.value < FONT_SIZE_MAX,
            labels: TAB_LABEL_OPTIONS.findIndex(o => o.value === tabLabelMode.value), place: TAB_PLACES.indexOf(tabPlace.value),
            web: file?.dpsDisplay === 'web' ? 1 : 0, switching: s.switching.value, switchError: s.switchError.value,
            autoBrowser: s.draft.autoOpenBrowser, autoUpdate: !!s.draft.autoCheckUpdate,
            url: s.url.value, urlCopied: s.urlCopied.value, allowLan: !!s.draft.allowLan,
            lanUrls: lan ? s.lanUrls.value : [],
            lanHint: lan ? (s.lanUrls.value.length ? '' : '找不到區網 IPv4 位址') : '需開啟允許區網連線並重新啟動。',
            pcap: s.draft.savePcapng, packetLog: !!s.draft.savePacketLog, packing: s.packing.value,
            logUsage: humanReadableBytes(u.logBytes), pcapUsage: humanReadableBytes(u.pcapBytes), chatUsage: humanReadableBytes(u.chatBytes),
            armed: s.armed.value ?? '', chatConfirm: s.chatConfirm.value,
            canSave: s.canSave.value, saveError: s.saveError.value, saved: s.showSaved.value, hints: s.savedHints.value,
            checks: checks.value,
        };
    }, { active });

    type At = { key: string; x: number; y: number };
    onActions('settings', {
        mem: (v: string) => { s.memText.value = v; },
        port: (v: string) => { s.portText.value = v; },
        autoPort: (v: boolean) => { s.draft.autoPort = v; },
        autoBrowser: (v: boolean) => { s.draft.autoOpenBrowser = v; },
        autoUpdate: (v: boolean) => { s.draft.autoCheckUpdate = v; },
        allowLan: (v: boolean) => { s.draft.allowLan = v; },
        pcap: (v: boolean) => { s.draft.savePcapng = v; },
        packetLog: (v: boolean) => { s.draft.savePacketLog = v; },
        font: (i: number) => setUiFont(fonts.value[i] ?? ''),
        size: (i: number) => setUiFontSize(FONT_SIZES[i].px),
        sizeBy: (by: number) => setUiFontSize(uiFontSize.value + by),
        labels: (i: number) => setTabLabelMode(TAB_LABEL_OPTIONS[i].value),
        place: (i: number) => setTabPlace(TAB_PLACES[i]),
        web: (i: number) => { if (!s.switching.value) void s.switchDps(i === 1 ? 'web' : 'desktop'); },
        save: () => s.save(),
        openCfg: () => s.openCfg(),
        revealCfg: () => s.revealCfg(),
        open: () => s.openBrowser(),
        copyUrl: () => s.copyUrl(),
        copy: (text: string) => s.copy(text),
        pathMenu: (e: At) => s.pathMenu(at(e)),
        urlMenu: (e: At) => s.urlMenu(at(e)),
        lanMenu: (e: At) => s.lanMenu(at(e), e.key),
        openLogs: () => s.openLogs(),
        pack: () => s.pack(),
        clear: (kind: LogKind) => s.clearKind(kind),
        chatAsk: () => { s.chatConfirm.value = true; },
        chatCancel: () => { s.chatConfirm.value = false; },
        chatClear: () => s.confirmChatClear(),
        npcap: () => openExternal(NPCAP_URL),
    });
};
