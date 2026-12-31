// useStardust.ts — the support effects of the stardust as text.
import { computed } from 'vue';
import { splitEffect } from '@/lib/effectText';
import type { GearStardust } from '@/lib/gearCode';
import type { GearData } from '@/vendor/gear/data.js';
import { SWITCHED, supportList } from '@/vendor/gear/stardust.js';

export function useStardust(props: { stardust: GearStardust; data: GearData }) {
    const effects = computed(() => supportList(props.stardust, props.data).map(e => {
        const { enabled } = props.stardust;
        const off = !!enabled && SWITCHED.includes(e.id) && !enabled.includes(e.id);
        const parts = (e.text ?? '').split('、').filter(Boolean).map(text => ({ text, line: splitEffect(text) }));
        return { ...e, parts, off, state: enabled && SWITCHED.includes(e.id) ? `・${off ? '未啟用' : '啟用'}` : '' };
    }));

    return { effects };
}
