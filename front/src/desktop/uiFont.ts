import { ref } from 'vue';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

// The font of the native windows; empty for the default.
export const uiFont = ref(loadSetting('font', '', (v): v is string => typeof v === 'string'));

export function setUiFont(name: string) {
    uiFont.value = name;
    saveSetting('font', name, '');
}

/** The sizes the settings recommend; 13 is that of the windows before v0.9.0. */
export const FONT_SIZES = [{ label: '小', px: 12 }, { label: '標準', px: 13 }, { label: '大', px: 15 }, { label: '特大', px: 17 }];
const FONT_SIZE = 13;
export const FONT_SIZE_MIN = 10;
export const FONT_SIZE_MAX = 20;

export const isFontSize = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= FONT_SIZE_MIN && (v as number) <= FONT_SIZE_MAX;

// The size of plain text in px; everything else in the native windows grows with it.
export const uiFontSize = ref(loadSetting('fontSize', FONT_SIZE, isFontSize));

export function setUiFontSize(px: number) {
    if (!isFontSize(px)) return;
    uiFontSize.value = px;
    saveSetting('fontSize', px, FONT_SIZE);
}
