// useSourceTable.ts — columns, cells and open rows of the source table.
import { computed, ref, watch } from 'vue';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { tableColumns } from '@/vendor/gear/columns.js';
import type { CapColumn } from '@/vendor/gear/crit.js';
import type { SharpnessColumn } from '@/vendor/gear/sharpness.js';
import type { Stats } from '@/vendor/gear/total.js';
import type { GearGroup, GearModel } from '@/lib/gearModel';
import { fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

export interface SourceTableProps {
    /** With the parts of the cap of the critical rate and of the piercing level. */
    groups: GearGroup[];
    cap: CapColumn;
    sharpness: SharpnessColumn;
    totals: GearModel['totals'];
    unclassified: GearModel['unclassified'];
    buffs: GearModel['buffs'];
    classId: number;
    /** Game data that is missing; '' when complete. */
    warning: string;
}

export function useSourceTable(props: SourceTableProps) {
    const arcana = computed(() => arcanaOf(props.classId));
    const allColumns = ref(loadSetting('equipmentOtherColumns', false, (v): v is boolean => typeof v === 'boolean'));
    watch(allColumns, v => saveSetting('equipmentOtherColumns', v));
    const columns = computed(() => tableColumns(arcana.value, [props.cap, props.sharpness], allColumns.value)
        .map(({ key, label }) => ({ key, label: GEAR_COLUMNS.find(c => c.key === key)?.label ?? label })));
    type ColumnKey = GearStatKey | 'critCap' | 'sharpness';
    const partText = (v: number | null | undefined, unit = '') => v === undefined ? '—' : v === null ? '缺' : `${v}${unit}`;
    const cell = (key: ColumnKey, of: { stats: Stats; critCap?: number | null; sharpness?: number | null }) =>
        key === 'critCap' ? partText(of.critCap, '%') : key === 'sharpness' ? partText(of.sharpness) : fmtStat(key, of.stats[key]);
    /** The last row, where a dash is a number that is not known. */
    const totalCell = (key: ColumnKey) =>
        key === 'critCap' || key === 'sharpness'
            ? cell(key, { stats: {}, critCap: props.cap.value ?? undefined, sharpness: props.sharpness.value ?? undefined })
            : fmtStat(key, props.totals[key].value);

    const openRows = ref(new Set<string>());
    const allOpen = computed(() => props.groups.every(g => openRows.value.has(g.id)));
    function toggle(id: string) {
        if (!openRows.value.delete(id)) openRows.value.add(id);
    }
    function toggleAll() {
        // The rows of the base open one by one only.
        openRows.value = new Set(allOpen.value ? [] : [...openRows.value, ...props.groups.map(g => g.id)]);
    }

    /** Says why the unclassified attack is not simply the rest; '' without buffs. */
    const buffNote = computed(() => props.buffs.length
        ? `身上有${props.buffs.join('、')}，最大傷害與最小傷害的未知差值已經扣掉這些增益，其他欄位沒有扣。` : '');

    return { arcana, buffNote, allColumns, columns, cell, totalCell, openRows, allOpen, toggle, toggleAll };
}
