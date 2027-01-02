import { ref } from 'vue';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

export type TabLabelMode = 'text' | 'icon' | 'both';

const MODES: TabLabelMode[] = ['text', 'icon', 'both'];
const isMode = (v: unknown): v is TabLabelMode => MODES.includes(v as TabLabelMode);

// How the main tab bar labels its tabs; the settings tab edits it.
export const tabLabelMode = ref<TabLabelMode>(loadSetting('tabLabelMode', 'both', isMode));

export function setTabLabelMode(m: TabLabelMode) {
    tabLabelMode.value = m;
    saveSetting('tabLabelMode', m, 'both');
}

export const TAB_LABEL_OPTIONS = [
    { value: 'text' as const, label: '文字' },
    { value: 'icon' as const, label: 'ICON' },
    { value: 'both' as const, label: '文字+ICON' },
];

export type TabPlace = 'top' | 'left';
export const TAB_PLACES: TabPlace[] = ['top', 'left'];

// Where the native window has its tabs.
export const tabPlace = ref<TabPlace>(loadSetting('tabPlace', 'top', (v): v is TabPlace => TAB_PLACES.includes(v as TabPlace)));

export function setTabPlace(p: TabPlace) {
    tabPlace.value = p;
    saveSetting('tabPlace', p, 'top');
}
