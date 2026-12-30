// The logic of the settings tab, shared by the web UI and the native one.
import { computed, onActivated, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
    dpsDisplayBody, isDirty, loadErrorNote, saveHints, validateMemoryLimit, validatePort, type AppConfig, type DpsDisplay,
} from '@/lib/appSettings';
import { copyWithFallback, fetchCaptureStatus } from '@/lib/captureStatus';
import { getConfig, openConfigFile, putConfig, revealConfigFile } from '@/lib/configApi';
import { emitDesktop } from '@/lib/desktopBridge';
import { clearLogs, getLogUsage, openLogsDir, packLogs, type LogKind, type LogUsage } from '@/lib/logsApi';
import { humanReadableBytes } from '@/lib/battleFilter';
import { isDesktop } from '@/lib/runtimeEnv';
import { captureStatus } from '@/store';
import { zhPunct } from '../../text/zhPunct';
import { useContextMenu } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';
import { useLicenseGuard } from '../../session';

export const NPCAP_URL = 'https://npcap.com';

// Convert the fixed wording only; backend-supplied text (paths) stays as is.
function loadNote(msg: string): string {
    const note = loadErrorNote(msg);
    const i = note.indexOf(msg);
    return zhPunct(note.slice(0, i)) + msg + zhPunct(note.slice(i + msg.length));
}

export function useSettings() {
    // The native app has no page origin to show, so it builds the loopback URL.
    const desktop = isDesktop();
    const guard = useLicenseGuard();
    const ctx = useContextMenu();
    const toast = useToast();

    const cfgPath = ref('');
    const effectivePort = ref(0);
    const effectiveLan = ref(false);
    const lanUrls = ref<string[]>([]);
    const file = ref<AppConfig | null>(null);
    const draft = reactive<AppConfig>({ savePcapng: false, autoOpenBrowser: false, autoCheckUpdate: true, autoPort: false, port: 0, memoryLimitMB: 150, allowLan: false, savePacketLog: false });
    const portText = ref('');
    const memText = ref('');
    const loadError = ref('');
    const fetchError = ref('');
    const saveError = ref('');
    const savedHints = ref<string[]>([]);
    const saving = ref(false);

    function adopt(c: AppConfig) {
        file.value = { ...c };
        Object.assign(draft, { ...c, autoCheckUpdate: c.autoCheckUpdate ?? true, allowLan: c.allowLan ?? false, savePacketLog: c.savePacketLog ?? false });
        portText.value = String(c.port);
        memText.value = String(c.memoryLimitMB);
    }

    async function load() {
        fetchError.value = '';
        try {
            const d = await getConfig();
            cfgPath.value = d.path;
            adopt(d.file);
            effectivePort.value = d.effective.port;
            effectiveLan.value = d.effective.allowLan ?? false;
            lanUrls.value = d.effective.lanUrls ?? [];
            loadError.value = d.loadError ? loadNote(d.loadError) : '';
        } catch (e) {
            if (guard(e)) return;
            fetchError.value = `無法讀取設定：${e instanceof Error ? e.message : String(e)}`;
        }
    }
    onMounted(() => { void load(); void refreshUsage(); });
    // Kept alive between tab switches: sizes may have changed meanwhile.
    onActivated(() => { void refreshUsage(); });

    // A type=number input may hand back a number, so normalise through String.
    const portNum = computed(() => String(portText.value).trim() === '' ? NaN : Number(portText.value));
    // Auto port ignores the port field, so an invalid value must not block saving.
    const portError = computed(() => draft.autoPort ? null : validatePort(portNum.value));
    // With auto port on, an invalid field falls back to the saved port.
    const savePort = computed(() =>
        draft.autoPort && validatePort(portNum.value) ? (file.value?.port ?? 0) : portNum.value);
    const memNum = computed(() => String(memText.value).trim() === '' ? NaN : Number(memText.value));
    const memError = computed(() => validateMemoryLimit(memNum.value));
    const lanDirty = computed(() => !!file.value && (file.value.allowLan ?? false) !== draft.allowLan);
    const dirty = computed(() =>
        !!file.value && (isDirty({ ...draft, port: savePort.value, memoryLimitMB: memNum.value }, file.value) || lanDirty.value));
    const canSave = computed(() => !!file.value && !portError.value && !memError.value && dirty.value && !saving.value);
    // Hide the stale "已儲存" block once further edits reopen the draft.
    const showSaved = computed(() => savedHints.value.length > 0 && !dirty.value);

    async function save() {
        if (!file.value || !canSave.value) return;
        saving.value = true;
        saveError.value = '';
        savedHints.value = [];
        try {
            const previous = file.value;
            const d = await putConfig({ ...draft, port: savePort.value, memoryLimitMB: memNum.value, dpsDisplay: previous.dpsDisplay });
            adopt(d.saved);
            cfgPath.value = d.path;
            loadError.value = '';
            const hints = saveHints(d.saved, previous, d.restartRequired).map(zhPunct);
            if ((previous.allowLan ?? false) !== (d.saved.allowLan ?? false)) hints.push('允許區網連線：重啟後生效');
            savedHints.value = hints;
        } catch (e) {
            if (!guard(e)) saveError.value = e instanceof Error ? e.message : String(e);
        } finally {
            saving.value = false;
        }
    }

    // The DPS-display switch saves at once, apart from the draft.
    const switching = ref(false);
    const switchError = ref('');
    async function switchDps(mode: DpsDisplay) {
        if (!file.value || mode === (file.value.dpsDisplay ?? 'desktop')) return;
        switching.value = true;
        switchError.value = '';
        try {
            const d = await putConfig(dpsDisplayBody(file.value, mode));
            file.value = { ...file.value, dpsDisplay: d.saved.dpsDisplay };
            draft.dpsDisplay = d.saved.dpsDisplay;
        } catch (e) {
            if (!guard(e)) switchError.value = `切換失敗：${e instanceof Error ? e.message : String(e)}`;
        } finally {
            switching.value = false;
        }
    }

    const wsPort = new URLSearchParams(location.search).get('wsPort');
    // A LAN browser must not be shown its own loopback; it uses the address it came in on.
    const url = computed(() => desktop
        ? `http://127.0.0.1:${effectivePort.value || wsPort || location.port}/`
        : `${location.origin}/`);

    async function copy(text: string) {
        toast.show(await copyWithFallback(text) === 'copied' ? '已複製' : '複製失敗');
    }
    const urlCopied = ref(false);
    async function copyUrl() {
        if (await copyWithFallback(url.value) === 'copied') {
            urlCopied.value = true;
            setTimeout(() => { urlCopied.value = false; }, 2000);
        } else toast.show('複製失敗');
    }
    const openBrowser = () => { void emitDesktop('control:open-browser'); };
    async function run(fn: () => Promise<unknown>, fail: string) {
        try { await fn(); } catch (e) {
            if (!guard(e)) toast.show(`${fail}：${e instanceof Error ? e.message : String(e)}`);
        }
    }
    const openCfg = () => run(openConfigFile, '開啟失敗');
    const revealCfg = () => run(revealConfigFile, '開啟失敗');
    const openLogs = () => run(openLogsDir, '開啟失敗');

    const usage = ref<LogUsage>({ logBytes: 0, pcapBytes: 0, chatBytes: 0 });
    async function refreshUsage() {
        try { usage.value = await getLogUsage(); } catch (e) { guard(e); }
    }
    // First click arms the button; a second click within 4s does the clear.
    const armed = ref<LogKind | null>(null);
    let armTimer: ReturnType<typeof setTimeout> | undefined;
    async function clearKind(kind: LogKind) {
        if (armed.value !== kind) {
            armed.value = kind;
            clearTimeout(armTimer);
            armTimer = setTimeout(() => { armed.value = null; }, 4000);
            return;
        }
        clearTimeout(armTimer);
        armed.value = null;
        await doClear(kind);
    }
    // Chat logs are personal, so they ask in a dialog instead of the two-click arm.
    const chatConfirm = ref(false);
    async function confirmChatClear() {
        chatConfirm.value = false;
        await doClear('chat');
    }
    async function doClear(kind: LogKind) {
        try {
            const r = await clearLogs(kind);
            toast.show(r.failed.length ? `已清除 ${humanReadableBytes(r.freedBytes)}，${r.failed.length} 個檔案清除失敗` : `已清除 ${humanReadableBytes(r.freedBytes)}`);
        } catch (e) {
            if (!guard(e)) toast.show(`清除失敗：${e instanceof Error ? e.message : String(e)}`);
        }
        await refreshUsage();
    }
    const packing = ref(false);
    async function pack() {
        packing.value = true;
        try { toast.show(`已打包：${await packLogs()}`); } catch (e) {
            if (!guard(e)) toast.show(`打包失敗：${e instanceof Error ? e.message : String(e)}`);
        } finally { packing.value = false; void refreshUsage(); }
    }
    onBeforeUnmount(() => clearTimeout(armTimer));

    function pathMenu(e: MouseEvent) {
        ctx.open(e, [{ label: '複製設定檔路徑', disabled: !cfgPath.value, action: () => copy(cfgPath.value) }]);
    }
    function lanMenu(e: MouseEvent, u: string) {
        ctx.open(e, [{ label: '複製網址', action: () => copy(u) }]);
    }
    function urlMenu(e: MouseEvent) {
        ctx.open(e, [{ label: '複製網址', action: () => copy(url.value) }]);
    }

    return {
        desktop, cfgPath, file, draft, portText, memText, loadError, fetchError, saveError, savedHints,
        saving, portError, memError, canSave, showSaved, save, switching, switchError, switchDps,
        effectiveLan, lanUrls, url, copy, urlCopied, copyUrl, openBrowser, openCfg, revealCfg, openLogs,
        usage, refreshUsage, armed, clearKind, chatConfirm, confirmChatClear, packing, pack, pathMenu,
        lanMenu, urlMenu,
    };
}

/** The Npcap and capture checks under the settings. */
export function useCaptureChecks(connected: () => boolean) {
    // Unknown status shows as all-false until the socket or the fetch reports.
    const status = computed(() => captureStatus.value ?? {
        npcapOk: false, gameDetected: false, capturing: false, lastPacketAt: 0,
    });
    const checks = computed(() => [
        { label: connected() ? '後端已連線' : '後端未連線', ok: connected(), dim: false },
        { label: status.value.npcapOk ? 'Npcap 已安裝' : 'Npcap 未安裝', ok: status.value.npcapOk, dim: false },
        { label: status.value.gameDetected ? '偵測到遊戲連線' : '尚未偵測到遊戲連線', ok: status.value.gameDetected, dim: !connected() },
        { label: status.value.capturing ? '正在擷取封包' : '未在擷取封包', ok: status.value.capturing, dim: !connected() },
    ]);

    onMounted(async () => {
        if (captureStatus.value) return;
        const s = await fetchCaptureStatus();
        if (s && !captureStatus.value) captureStatus.value = s;
    });

    return { checks };
}
