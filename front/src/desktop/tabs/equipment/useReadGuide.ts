// useReadGuide.ts — summary and folding of the read steps.
import { computed, ref, watch } from 'vue';
import type { ReadItem } from '@/lib/gearReads';

export function useReadGuide(props: { items: ReadItem[]; replay: boolean }) {
    const ICON = { read: 'mdi-check', none: 'mdi-check', missing: 'mdi-circle-outline', failed: 'mdi-alert-outline' };
    const STATE = { read: '已讀到', none: '已讀到', missing: '還沒讀到', failed: '讀不到' };

    const isRead = (i: ReadItem) => i.state === 'read' || i.state === 'none';

    const done = computed(() => props.items.every(i => i.state !== 'missing'));
    const summary = computed(() => {
        const { items } = props;
        const read = items.filter(isRead).length;
        const failed = items.filter(i => i.state === 'failed').length;
        if (read === items.length) return '全部讀到了';
        return `讀到 ${read}／${items.length} 項${failed ? `，${failed} 項這一版讀不到` : ''}`;
    });

    // A replay cannot be completed, so it does not ask for it.
    const settled = computed(() => done.value || props.replay);
    const open = ref(!settled.value);
    watch(settled, v => { open.value = !v; });

    return { ICON, STATE, isRead, summary, open };
}
