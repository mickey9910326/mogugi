import { ref } from 'vue';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

// The font of the native windows; empty for the default.
export const uiFont = ref(loadSetting('font', '', (v): v is string => typeof v === 'string'));

export function setUiFont(name: string) {
    uiFont.value = name;
    saveSetting('font', name);
}
