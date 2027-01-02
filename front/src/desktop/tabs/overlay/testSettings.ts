// Stand-ins for the desktop side of the settings pages; each test file wires them in with vi.mock.
import { effectScope, ref } from 'vue';
import { vi } from 'vitest';
import type { OverlayState } from '@/lib/overlayProtocol';
import { defaultOverlaySettings, type OverlaySettings } from '@/lib/overlaySettings';

export const settings = ref<OverlaySettings>(defaultOverlaySettings());
export const state = ref<OverlayState | null>(null);
export const desktop = { setLayout: vi.fn(), removeLayout: vi.fn(), replaceLayouts: vi.fn(), updated: vi.fn() };

export const custom = ref(true);

export const linkMock = {
    overlayCustom: custom,
    setOverlayCustom(on: boolean) { custom.value = on; },
    overlaySettings: settings,
    updateOverlaySettings(mut: (s: OverlaySettings) => void) {
        desktop.updated();
        const next = JSON.parse(JSON.stringify(settings.value)) as OverlaySettings;
        mut(next);
        settings.value = next;
    },
};
export const stateMock = { useOverlayState: () => ({ state, ...desktop }) };

export const setLayouts = (layout: OverlayState['layout'] = {}) => {
    state.value = {
        locked: true, hotkey: '', hotkeyError: '', licensed: true, elevated: true, elevateError: '', hidden: false,
        visibleHotkey: '', visibleHotkeyError: '', layout, gameFound: true,
    };
};
export function resetSettings() {
    settings.value = defaultOverlaySettings();
    custom.value = true;
    setLayouts();
    Object.values(desktop).forEach(f => f.mockReset());
}
/** Runs a composable that has no lifecycle hooks. */
export const use = <T>(f: () => T): T => effectScope(true).run(f)!;
