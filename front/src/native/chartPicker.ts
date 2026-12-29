// The box of a chart window that lists statuses to add, with a search.
import { computed, ref, shallowRef } from 'vue';
import { filterSections, type PickerSection } from '@/chart/views/pickerTypes';
import { onActions, publish } from './view';

interface Open { x: number; y: number; caption: string; empty: string; sections: () => PickerSection[]; pick: (section: string, ccId: number) => void }

export function chartPicker(prefix: string) {
    const open = shallowRef<Open | null>(null);
    const query = ref('');
    const all = computed(() => open.value?.sections() ?? []);
    publish(`${prefix}picker`, () => {
        const o = open.value;
        if (!o) return null;
        const shown = filterSections(all.value, query.value);
        return {
            shown: true, x: o.x, y: o.y, caption: o.caption,
            empty: !all.value.some(s => s.items.length) ? o.empty : shown.length ? '' : '沒有符合的狀態',
            sections: shown.map(s => ({
                key: s.key, label: s.label ?? '',
                items: s.items.map(i => ({ id: i.ccId, name: i.name, note: i.note, tip: i.tip ?? i.name, used: !!i.used })),
            })),
        };
    }, { every: 0 });
    onActions(`${prefix}picker`, {
        query: (q: string) => { query.value = q; },
        pick: ([section, id]: string[]) => { open.value?.pick(section, Number(id)); open.value = null; },
        close: () => { open.value = null; },
    });
    return { show: (o: Open) => { query.value = ''; open.value = o; } };
}
