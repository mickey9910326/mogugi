import { computed } from 'vue';
import { layoutOf } from '@/lib/overlayComponents';
import { defaultDpsLook, type DpsLook, type SizeChoice } from '@/lib/overlaySections';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import { useOverlayState } from '../../overlay/useOverlayState';

export const COLUMNS = [
    { key: 'dps', label: 'DPS' },
    { key: 'total', label: '總傷害' },
    { key: 'share', label: '佔比' },
] as const;
export const TOP = [
    { key: 'boss', label: 'BOSS 名稱' },
    { key: 'hpPct', label: '血量 %' },
    { key: 'hpLeft', label: '剩餘血量' },
    { key: 'time', label: '時間' },
    { key: 'partyDps', label: '隊伍 DPS' },
] as const;
export const MIN_ROWS = 1;
export const MAX_ROWS = 20;

export function useDpsSettings() {
    const { state, setLayout } = useOverlayState();
    const d = computed(() => overlaySettings.value.dpsLook);
    const set = (mut: (d: DpsLook) => void) => updateOverlaySettings(s => mut(s.dpsLook));
    const setFont = (v: { size: SizeChoice; px: number }) => set(x => { x.font = v.size; x.fpx = v.px; });
    const resetLook = () => set(x => { const z = defaultDpsLook(); x.font = z.font; x.fpx = z.fpx; x.bg = z.bg; });

    // 顯示列數 lives in the dps layout, not in the settings.
    const rows = computed(() => layoutOf('dps', state.value?.layout).maxRows);
    function stepRows(delta: number) {
        const lay = layoutOf('dps', state.value?.layout);
        const next = Math.min(MAX_ROWS, Math.max(MIN_ROWS, lay.maxRows + delta));
        if (next !== lay.maxRows) setLayout('dps', { ...lay, maxRows: next });
    }
    return { d, set, setFont, resetLook, rows, stepRows };
}
