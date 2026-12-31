import { computed, effectScope, ref, watch } from 'vue';
import { useDesktopApp } from '@/desktop/useDesktopApp';
import { captureView } from '@/desktop/shell/captureView';
import { uiFont, uiFontSize } from '@/desktop/uiFont';
import { useToast } from '@/desktop/ui/useToast';
import { tabLabelMode, tabPlace } from '@/desktop/tabLabelMode';
import { emitDesktop } from '@/lib/desktopBridge';
import { createLicenseFlow } from '@/lib/licenseFlow';
import { openExternal } from '@/lib/openExternal';
import { sourceBannerText } from '@/lib/sourceBanner';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { useUpdateStatus } from '@/lib/updateStatus';
import { captureStatus } from '@/store';
import { onHost } from './prelude';
import { mount } from './vue';
import { onActions, publish, sendPending } from './view';
import { chartsOpen, startCharts } from './charts';
import { TABS } from './tabs';
import { startMenus } from './menus';

/** False while the main window is hidden or minimised: its views are not computed then. */
const shown = ref(true);
onHost('shown', on => { shown.value = on === '1'; if (shown.value) sendPending(); });

export function start(): void {
    mount(() => {
        const app = useDesktopApp({ tabs: Object.keys(TABS), startCharts });
        const on = () => shown.value;
        const session = app.session;
        const source = computed(() => session.value?.source.value ?? null);
        const view = computed(() => captureView(session.value?.connected.value ?? false, captureStatus.value));

        publish('app', () => ({
            phase: app.phase.value, error: app.errorMsg.value, tab: app.tab.value, labels: tabLabelMode.value, side: tabPlace.value === 'left',
            status: view.value.text, tone: view.value.tone,
            owner: session.value?.ownerName.value ?? '',
            replay: sourceBannerText(source.value), replaying: source.value?.Mode === 'replay',
            message: session.value?.messageBox.value ?? '',
        })); // Also while hidden: the taskbar shows the window title.
        watch(uiFont, f => emitDesktop('win:font', f), { immediate: true });
        watch(uiFontSize, px => emitDesktop('win:font-size', px), { immediate: true });
        const { items } = useToast();
        publish('toasts', () => items.map(t => t.text), { every: 0 });
        startMenus();

        watch(() => session.value?.notice.value, n => { if (n) useToast().show(n.text, 4000); });

        // A tab is set up when first opened and then kept, like <KeepAlive>.
        const opened = new Set<string>();
        const scope = effectScope();
        watch([app.tab, app.phase] as const, ([id, phase]) => {
            if (phase !== 'ready') return;
            if (!opened.has(id)) {
                opened.add(id);
                const active = () => on() && app.tab.value === id && app.phase.value === 'ready';
                // The chart windows show the fight the battle tab works out, so it goes on for them.
                const needed = () => active() || (id === 'battle' && chartsOpen.value);
                scope.run(() => mount(() => TABS[id](active, needed)));
            }
            sendPending();
        }, { immediate: true });

        const importBattles = ref(loadSetting('importBattles', false, (v): v is boolean => typeof v === 'boolean'));
        onActions('app', {
            tab: (id: string) => { app.tab.value = id; },
            retry: () => app.checkLicense(),
            closeMessage: () => { if (session.value) session.value.messageBox.value = null; },
            stopReplay: () => emitDesktop('replay:stop'),
            replay: () => emitDesktop('replay:open', { importBattles: importBattles.value }),
            importBattles: (v: boolean) => { importBattles.value = v; saveSetting('importBattles', v); },
            openUrl: (u: string) => openExternal(u),
        });
        publish('import', () => ({ battles: importBattles.value }), { active: on });

        const flow = createLicenseFlow({ fetch: (...a) => fetch(...a), openUrl: openExternal });
        const tick = ref(0);
        let before = flow.state;
        flow.onChange(() => {
            tick.value++;
            if (flow.state === 'activated' && before !== 'activated') void app.checkLicense();
            before = flow.state;
        });
        publish('license', () => ({ n: tick.value, state: flow.state, message: flow.message, remaining: flow.remaining, busy: flow.busy }), { active: on });
        onActions('license', { start: () => flow.start(), cancel: () => flow.cancel() });

        const update = useUpdateStatus();
        publish('update', () => ({ status: update.status.value, started: update.applyStarted.value }), { active: on });
        onActions('update', { apply: () => update.apply(), check: () => update.check() });
    });
}
