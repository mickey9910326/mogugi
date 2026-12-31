import { defaultGeneral, type OverlayGeneral } from '@/lib/overlaySections';
import { updateOverlaySettings } from '../../overlay/overlayLink';

export type ColorKey = 'warn' | 'gone' | 'ok';
export const COLORS: { key: ColorKey; label: string }[] = [
    { key: 'warn', label: '到期提醒' }, { key: 'gone', label: '失效' }, { key: 'ok', label: 'OK' },
];
export const TENTHS_INFO = '剩不到 10 秒時，倒數顯示到 0.1 秒。\n\n'
    + '開啟後，整個 overlay 固定每 0.1 秒更新一次（平常是 0.25 秒），CPU 負擔會增加，圖示越多越明顯。'
    + '電腦較慢，或開啟後遊戲變卡時，建議關閉。';
export const set = (mut: (g: OverlayGeneral) => void) => updateOverlaySettings(s => mut(s.general));
export const setScale = (v: number) => updateOverlaySettings(s => { s.scale = v; });
export const setTenths = (on: boolean) => set(g => { if (on) g.tenths = true; else delete g.tenths; });
export const resetBg = () => set(g => { g.bg = defaultGeneral().bg; });
export const resetColors = () => set(g => { const d = defaultGeneral(); g.warn = d.warn; g.gone = d.gone; g.ok = d.ok; });
