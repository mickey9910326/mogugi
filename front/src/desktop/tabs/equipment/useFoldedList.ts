// useFoldedList.ts — whether the single items of a source are listed, remembered per source.
import { computed, ref, watch } from 'vue';
import { statRows, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

export function useFoldedList(props: { id: string; sum: Partial<Record<GearStatKey, number>>; critCap?: number | null }) {
    const KEY = 'equipmentOpenLists';
    const stored = () => loadSetting<string[]>(KEY, [], (v): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string'));
    const open = ref(false);
    watch(() => props.id, id => { open.value = stored().includes(id); }, { immediate: true });
    function toggle() {
        open.value = !open.value;
        // Read again: another list may have been switched since.
        saveSetting(KEY, [...stored().filter(id => id !== props.id), ...(open.value ? [props.id] : [])]);
    }
    const sumRows = computed(() => statRows(props.sum, props.critCap));

    return { open, toggle, sumRows };
}
