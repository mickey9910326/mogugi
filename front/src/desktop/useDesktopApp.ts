import { onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import { initDesktop } from '@/lib/desktopBridge';
import { createBackendSession, type BackendSession } from '@/lib/backendSession';
import { loadNameMaps } from '@/lib/gameData';
import { LicenseRequiredError } from '@/lib/configApi';
import { isDesktop, wsUrl } from '@/lib/runtimeEnv';
import { LICENSE_GUARD_KEY, SESSION_KEY, TAB_SWITCH_KEY } from './session';
import { startOverlayLink } from './overlay/overlayLink';
import { startFrameRecords } from './overlay/frameRecords';
import { useOverlayState } from './overlay/useOverlayState';
import { useToast } from './ui/useToast';

export type Phase = 'boot' | 'license' | 'ready' | 'error';

/** The app around the tabs: activation, the backend session and the links to other windows. */
export function useDesktopApp(o: {
    /** Tab ids; the first one shows at the start. */
    tabs: string[];
    /** Serves the separate chart windows; resolves to a stop function. */
    startCharts: () => Promise<() => void>;
}) {
    const phase = ref<Phase>('boot');
    const tab = ref(o.tabs[0]);
    const errorMsg = ref('');
    const licenseUser = ref('');
    const session = shallowRef<BackendSession | null>(null);

    provide(SESSION_KEY, () => session.value);
    // Any /api 403 sends the user back to the license screen.
    function licenseGuard(e: unknown): boolean {
        if (!(e instanceof LicenseRequiredError)) return false;
        phase.value = 'license';
        return true;
    }
    provide(LICENSE_GUARD_KEY, licenseGuard);
    provide(TAB_SWITCH_KEY, (id: string) => { if (o.tabs.includes(id)) tab.value = id; });

    async function enter() {
        if (!await loadNameMaps()) toast.show(GAMEDATA_MISSING, 10000);
        if (!session.value) {
            session.value = createBackendSession({ url: wsUrl() + '?history=1', history: true });
            session.value.connect();
        }
        phase.value = 'ready';
    }

    const GAMEDATA_MISSING = '遊戲資料缺少，名稱與圖示無法顯示';

    const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

    // Three outcomes: license inactive, backend unreachable, or a boot failure after activation.
    async function checkLicense() {
        let activated: boolean;
        try {
            const d = await (await fetch('/api/license/status')).json();
            licenseUser.value = d.displayName || '';
            activated = !!d.activated;
        } catch (e) {
            errorMsg.value = `無法連線到本機服務：${msgOf(e)}`;
            phase.value = 'error';
            return;
        }
        if (!activated) { phase.value = 'license'; return; }
        try {
            await enter();
        } catch (e) {
            errorMsg.value = `啟動失敗：${msgOf(e)}`;
            phase.value = 'error';
        }
    }

    // A license that lapses mid-session must send the user back to activation.
    const RECHECK_MS = 60_000;
    // Expired inside a dungeon: the backend waits for the run to end, and the
    // login has to show before the player enters the next one.
    const RECHECK_EXPIRED_MS = 2_000;
    let recheck: ReturnType<typeof setTimeout> | undefined;
    let recheckRun = 0;
    function stopRecheck() {
        recheckRun++;
        clearTimeout(recheck);
    }
    function scheduleRecheck(ms: number) {
        const run = recheckRun;
        recheck = setTimeout(async () => {
            let next = RECHECK_MS;
            try {
                const d = await (await fetch('/api/license/status')).json();
                if (run !== recheckRun) return;
                if (!d.activated) { phase.value = 'license'; return; }
                if (d.expired) next = RECHECK_EXPIRED_MS;
            } catch { /* transient; the next tick tries again */ }
            if (run === recheckRun) scheduleRecheck(next);
        }, ms);
    }
    // Chart windows are served only while the app is ready (not on the license or error screens).
    let hub: Promise<() => void> | undefined;
    function stopHub() {
        const h = hub;
        hub = undefined;
        h?.then(stop => stop()).catch(e => console.error('chart hub stop failed', e));
    }
    // The overlay link follows the same lifecycle as the hub.
    let link: Promise<() => void> | undefined;
    let stopFrames: (() => void) | undefined;
    function stopLink() {
        stopFrames?.();
        stopFrames = undefined;
        const l = link;
        link = undefined;
        l?.then(stop => stop()).catch(e => console.error('overlay link stop failed', e));
    }

    // A registration failure is toasted per attempt: once per text, again after the error cleared or a new set call.
    const toast = useToast();
    const { state: overlayState, refresh: refreshOverlayState, hotkeyAttempts, visibleHotkeyAttempts } = useOverlayState();
    const hotkeyErrorKeys = [
        { key: 'hotkeyError', attempts: hotkeyAttempts },
        { key: 'visibleHotkeyError', attempts: visibleHotkeyAttempts },
    ] as const;
    const lastHotkeyErrors = hotkeyErrorKeys.map(k => ({ err: '', attempts: k.attempts.value }));
    watch(overlayState, st => {
        hotkeyErrorKeys.forEach(({ key, attempts }, i) => {
            const last = lastHotkeyErrors[i];
            const err = st?.[key] ?? '';
            if (!err) { last.err = ''; return; }
            if (err !== last.err || attempts.value !== last.attempts) toast.show(err, 6000);
            last.err = err;
            last.attempts = attempts.value;
        });
    });

    watch(phase, (p, prev) => {
        stopRecheck();
        if (p === 'ready') scheduleRecheck(RECHECK_MS);
        stopHub();
        stopLink();
        // Leaving ready (e.g. license lapsed): Go closes the overlays when it is no longer licensed.
        if (isDesktop() && prev === 'ready' && p !== 'ready') void refreshOverlayState();
        if (p === 'ready') {
            const started = o.startCharts();
            hub = started;
            started.catch(e => console.error('chart hub start failed', e));
            if (isDesktop()) {
                const linked = startOverlayLink();
                link = linked;
                stopFrames = startFrameRecords();
                linked.catch(e => console.error('overlay link start failed', e));
                // After the hello listener exists, refresh the overlay state and the license flag.
                void linked.then(() => refreshOverlayState()).catch(() => {});
            }
        }
    });

    onMounted(async () => {
        await initDesktop();
        await checkLicense();
    });
    onBeforeUnmount(() => {
        stopRecheck();
        stopHub();
        stopLink();
    });

    return { phase, errorMsg, licenseUser, session, tab, checkLicense };
}
