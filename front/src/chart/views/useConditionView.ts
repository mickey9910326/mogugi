import { computed, ref } from 'vue';
import type { ChartData, ChartOpts } from '@/lib/chartProtocol';
import type { ConditionPayload, StatusRow } from '@/desktop/windows/conditionPayload';
import { fmtCoverage } from '@/lib/skillAnalysis';
import { formatMinSec } from '@/lib/util';
import type { PickerSection } from './pickerTypes';

export type SortKey = 'pick' | 'cov' | 'first' | 'name';
export const SORTS: { key: SortKey; label: string }[] = [
    { key: 'pick', label: '依挑選順序' }, { key: 'cov', label: '依活躍覆蓋' },
    { key: 'first', label: '依首次出現' }, { key: 'name', label: '依名稱' },
];

/** What the status timeline window shows, without its layout. */
export function useConditionView(props: { readonly data: ChartData | null }, setOpts: (patch: Partial<ChartOpts>) => void) {
    const payload = computed(() => props.data?.payload as ConditionPayload | undefined);
    const sortKey = ref<SortKey>('pick');
    const showGaps = ref(true);

    const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) =>
        a === null ? (b === null ? 0 : 1) : b === null ? -1 : (a - b) * dir;
    const sorted = computed<StatusRow[]>(() => {
        const rows = [...(payload.value?.rows ?? [])];
        if (sortKey.value === 'cov') rows.sort((a, b) => nullsLast(a.stats.covActive, b.stats.covActive, -1));
        else if (sortKey.value === 'first') rows.sort((a, b) => nullsLast(a.stats.first, b.stats.first, 1));
        else if (sortKey.value === 'name') rows.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
        return rows;
    });

    const origin = computed(() => payload.value?.fightStart ?? payload.value?.win?.[0] ?? 0);
    const rel = (t: number) => formatMinSec(t - origin.value);
    const dur = (s: number) => (s < 60 ? `${s.toFixed(1)}s` : formatMinSec(s));
    const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(0)}%`);
    const covClass = (v: number | null) => (v === null ? '' : v >= 0.6 ? 'ok' : v >= 0.4 ? 'warn' : 'err');

    function pick(ccId: number) {
        const p = payload.value;
        if (!p) return;
        setOpts({ pickEdit: { key: p.classKey, ids: [...p.rows.map(r => r.ccId), ccId], t: Date.now() } });
    }
    // Clearing this class's picks makes the battle tab's self CC list apply again.
    function resetPicks() {
        const p = payload.value;
        if (p) setOpts({ pickEdit: { key: p.classKey, ids: null, t: Date.now() } });
    }
    const pickerSections = computed<PickerSection[]>(() => [{
        key: 'all',
        items: (payload.value?.options ?? []).map(o => ({
            key: String(o.ccId), ccId: o.ccId, name: o.name, icon: o.icon,
            note: o.covActive === null ? '—' : fmtCoverage(o.covActive),
            tip: `${o.name}　活躍覆蓋 ${o.covActive === null ? '—' : fmtCoverage(o.covActive)}`,
        })),
    }]);
    function remove(ccId: number) {
        const p = payload.value;
        if (!p) return;
        setOpts({ pickEdit: { key: p.classKey, ids: p.rows.map(r => r.ccId).filter(i => i !== ccId), t: Date.now() } });
    }

    return { payload, sortKey, showGaps, sorted, origin, rel, dur, pct, covClass, pick, resetPicks, remove, pickerSections };
}
