import type { SizeChoice, SizePresets } from '@/lib/overlaySections';

export interface SizeValue { size: SizeChoice; px: number }

const ALL: { value: SizeChoice; label: string }[] = [
    { value: 's', label: '小' }, { value: 'm', label: '中' }, { value: 'l', label: '大' },
    { value: 'xl', label: '特大' }, { value: 'c', label: '自訂' },
];
// A preset the field has no px for is not offered.
export const sizeOptions = (presets: SizePresets) => ALL.filter(o => o.value === 'c' || presets[o.value] !== undefined);
export const sizePx = (v: SizeValue, presets: SizePresets) => v.size === 'c' ? v.px : presets[v.size] ?? v.px;
// 自訂 starts from the size shown now.
export const pickSize = (v: SizeValue, size: SizeChoice, presets: SizePresets): SizeValue =>
    ({ size, px: size === 'c' ? sizePx(v, presets) : v.px });
export function typedSize(raw: string, min: number, max: number): SizeValue | null {
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || raw.trim() === '') return null;
    return { size: 'c', px: Math.min(max, Math.max(min, n)) };
}
