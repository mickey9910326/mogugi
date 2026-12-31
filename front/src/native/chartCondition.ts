// 狀態時間軸.
import { computed } from 'vue';
import { SORTS, useConditionView } from '@/chart/views/useConditionView';
import { formatDuration } from '@/lib/util';
import type { ChartLink } from './charts';
import { chartPicker } from './chartPicker';
import { tipSource } from './tips';
import { onActions, publish } from './view';

export function conditionWindow({ prefix, props, setOpts, sendRange }: ChartLink): void {
    const v = useConditionView(props, setOpts);
    const { payload } = v;
    const picker = chartPicker(prefix);
    /** Times go out in ms from the start of the fight, as Plot in native/src/plot.rs draws them. */
    const ms = (t: number) => Math.round((t - v.origin.value) * 1000);
    const pairs = (spans: readonly (readonly [number, number])[]) => spans.map(([a, b]) => `${ms(a)} ${ms(b)}`).join(' ');

    publish(`${prefix}cond.view`, () => {
        const p = payload.value;
        if (!p) return null;
        return {
            ready: true, player: p.player, arcana: `秘法：${p.className}（清單依秘法記住）`,
            time: `${p.activeSec === null ? '活躍 —' : `活躍 ${formatDuration(p.activeSec)}`}／全場 ${formatDuration(p.rangeSec)}`,
            sorts: SORTS.map(s => s.label), sort: SORTS.findIndex(s => s.key === v.sortKey.value), gaps: v.showGaps.value,
            hasWin: !!p.win, from: p.win ? ms(p.win[0]) : 0, to: p.win ? ms(p.win[1]) : 1, inv: pairs(p.invincible), more: p.options.length,
        };
    });
    const rows = computed(() => v.sorted.value.map(r => ({
        id: r.ccId, name: r.name, lane: Number(/(\d+)\)$/.exec(r.color)?.[1] ?? 1) - 1,
        segs: pairs(r.segs.map(s => [s.a, s.b] as const)), gaps: v.showGaps.value ? pairs(r.gaps) : '',
        n: String(r.stats.n), all: v.pct(r.stats.covAll), allTone: v.covClass(r.stats.covAll),
        active: v.pct(r.stats.covActive), activeTone: v.covClass(r.stats.covActive), gap: r.stats.maxGap === null ? '—' : v.dur(r.stats.maxGap),
    })));
    publish(`${prefix}cond.rows`, () => rows.value);

    tipSource(`${prefix}cond.at`, key => {
        const [id, at] = key.split('/').map(Number);
        const row = payload.value?.rows.find(r => r.ccId === id);
        const s = row?.segs.find(x => ms(x.a) <= at && at <= ms(x.b));
        return s ? `${row!.name}\n${v.rel(s.a)} → ${v.rel(s.b)}　持續 ${v.dur(s.b - s.a)}\n施加者：${s.by || '未知'}` : '';
    });
    onActions(`${prefix}cond`, {
        sort: (i: number) => { v.sortKey.value = SORTS[i].key; },
        gaps: (on: boolean) => { v.showGaps.value = on; },
        zoom: ([a, b]: number[]) => sendRange({ min: v.origin.value + a / 1000, max: v.origin.value + b / 1000 }),
        unzoom: () => sendRange(null),
        remove: (id: number) => v.remove(id),
        reset: () => v.resetPicks(),
        add: (e: { x: number; y: number }) => picker.show({
            x: e.x, y: e.y, caption: '％ 為活躍覆蓋', empty: payload.value?.rows.length ? '全部都已加入' : '這個角色沒有出現過狀態',
            sections: () => v.pickerSections.value, pick: (_, id) => v.pick(id),
        }),
    });
}
