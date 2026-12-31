import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import type { ChartData, ChartOpts } from '@/lib/chartProtocol';
import type { SkillHit, SkillPayload } from '@/desktop/windows/skillPayload';
import { fmtCoverage, matchesGroup, type SkillGroupsState } from '@/lib/skillAnalysis';
import { formatDuration, formatMinSec, humanReadableNumber } from '@/lib/util';

const DEBOUNCE_MS = 150;
export const SLOT_W = 24;
// Header floor per section, so its label, note and reset button fit above few columns.
export const GROUP_MIN_W = 230;
export const SPLIT_MIN = 80;
export const SPLIT_BOTTOM_MIN = 120;
export const SPLIT_DEFAULT = 0.45;

/** A status column of the hit list. */
export interface Slot { side: 'self' | 'target'; id: number; name: string; tip: string; sep?: boolean }
export interface SlotGroup { side: 'self' | 'target'; slots: Slot[]; hiddenIds: string[]; sep: boolean; width: number; pad: number }

/** The rules of the skill window, without its layout; `winH` is the height the two blocks share. */
export function useSkillView(props: { readonly data: ChartData | null }, setOpts: (patch: Partial<ChartOpts>) => void, winH: Ref<number>) {
    const payload = computed(() => props.data?.payload as SkillPayload | undefined);

    // Edits go out debounced and flush on unmount/pagehide. After sending, payload values are
    // ignored until one carries t >= our t (an echo or a newer stored edit that rejected ours).
    function makeEdit<V>(o: {
        read: () => { v: V; t: number } | undefined; apply: (v: V) => void;
        make: (v: V, t: number) => Partial<ChartOpts>; busy?: () => boolean;
    }) {
        let queued: { v: V } | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let pendingT: number | null = null;
        function sync() {
            const r = o.read();
            if (!r || queued || o.busy?.()) return;
            if (pendingT !== null) {
                if (r.t < pendingT) return;
                pendingT = null;
            }
            o.apply(r.v);
        }
        function send() {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            const q = queued;
            if (!q) return;
            queued = null;
            pendingT = Date.now();
            setOpts(o.make(q.v, pendingT));
        }
        return {
            sync,
            edit(v: V) {
                queued = { v };
                if (timer !== null) clearTimeout(timer);
                timer = setTimeout(send, DEBOUNCE_MS);
            },
            flush: send,
        };
    }

    // Upper block height as a ratio of the window, so it survives window resizes.
    const clampH = (h: number) => Math.max(SPLIT_MIN, Math.min(h, winH.value - SPLIT_BOTTOM_MIN));
    const ratio = ref(SPLIT_DEFAULT);
    const topH = computed(() => clampH(ratio.value * winH.value));
    const dragging = ref(false);
    const splitEdit = makeEdit<number>({
        read: () => (typeof payload.value?.split === 'number' ? { v: payload.value.split, t: payload.value.splitT } : undefined),
        apply: v => { ratio.value = v; },
        make: (v, t) => ({ splitEdit: { ratio: v, t } }),
        busy: () => dragging.value,
    });
    function setTopH(h: number, save: boolean) {
        ratio.value = clampH(h) / winH.value;
        if (save) splitEdit.edit(ratio.value);
    }

    function resetSplit() {
        setTopH(SPLIT_DEFAULT * winH.value, true);
    }

    // Local copy so edits show at once; the stored state comes back with the next payload.
    const local = ref<SkillGroupsState | null>(null);
    const activeId = ref('');
    const groupsEdit = makeEdit<SkillGroupsState>({
        read: () => (payload.value ? { v: payload.value.groups, t: payload.value.groupsT } : undefined),
        apply: v => { local.value = JSON.parse(JSON.stringify(v)); },
        make: (v, t) => ({ groupsEdit: { state: v, t } }),
    });

    const hidden = ref(new Set<string>());
    const hiddenEdit = makeEdit<string[]>({
        read: () => (payload.value ? { v: payload.value.hiddenCc, t: payload.value.hiddenT } : undefined),
        apply: v => { hidden.value = new Set(v); },
        make: (v, t) => ({ hiddenEdit: { ids: v, t } }),
    });
    function setHidden(next: Set<string>) {
        hidden.value = next;
        hiddenEdit.edit([...next]);
    }

    watch(() => payload.value && [JSON.stringify(payload.value.groups), payload.value.groupsT].join('|'), groupsEdit.sync, { immediate: true });
    watch(() => payload.value && [payload.value.split, payload.value.splitT].join('|'), splitEdit.sync, { immediate: true });
    watch(() => payload.value && [payload.value.hiddenCc.join(','), payload.value.hiddenT].join('|'), hiddenEdit.sync, { immediate: true });

    watch(local, s => {
        if (!s) return;
        if (!s.groups.some(g => g.id === activeId.value)) activeId.value = payload.value?.skills ? '' : s.baseId;
    }, { immediate: true });

    function onChange(next: SkillGroupsState) {
        local.value = next;
        groupsEdit.edit(next);
    }
    function flushAll() {
        groupsEdit.flush();
        splitEdit.flush();
        hiddenEdit.flush();
    }
    onBeforeUnmount(flushAll);

    const activeGroup = computed(() => local.value?.groups.find(g => g.id === activeId.value));
    const matches = (h: SkillHit) => !activeGroup.value
        || matchesGroup(h.cond.map(c => c.id), h.targetCond.map(c => c.id), activeGroup.value);

    const onlyMatch = ref(false);
    const shownHits = computed(() => (onlyMatch.value ? (payload.value?.hits ?? []).filter(matches) : payload.value?.hits ?? []));
    const lit = (side: 'self' | 'target', id: number) => !!activeGroup.value?.conds.some(c => c.side === side && c.ccId === id);

    const hasCc = (h: SkillHit, side: 'self' | 'target', id: number) => (side === 'target' ? h.targetCond : h.cond).some(c => c.id === id);
    const ccKey = (side: 'self' | 'target', id: number) => `${side}:${id}`;
    const hideCol = (s: Slot) => setHidden(new Set(hidden.value).add(ccKey(s.side, s.id)));
    const has = (h: SkillHit, s: Slot) => hasCc(h, s.side, s.id);

    type CountMap = Map<number, { name: string; n: number }>;
    function countCc(hits: SkillHit[]): Record<'self' | 'target', CountMap> {
        const count = { target: new Map() as CountMap, self: new Map() as CountMap };
        for (const h of hits) {
            for (const [side, list] of [['target', h.targetCond], ['self', h.cond]] as const) {
                const seen = new Set<number>();
                for (const c of list) {
                    if (seen.has(c.id)) continue;
                    seen.add(c.id);
                    const e = count[side].get(c.id);
                    if (e) e.n++;
                    else count[side].set(c.id, { name: c.name, n: 1 });
                }
            }
        }
        return count;
    }

    // Columns follow the listed hits; the tooltip coverage uses all hits, like the picker.
    const layout = computed(() => {
        const hits = shownHits.value;
        const all = payload.value?.hits ?? [];
        const count = countCc(hits);
        const total = hits === all ? count : countCc(all);
        const out: Slot[] = [];
        const groups: SlotGroup[] = [];
        for (const side of ['target', 'self'] as const) {
            const sorted = [...count[side]].map(([id, e]) => ({ id, name: e.name, n: e.n }))
                .sort((a, b) => b.n - a.n || a.id - b.id);
            // Statuses on every hit get no column, unless the active group needs the highlight.
            const cand = sorted.filter(x => x.n !== hits.length || lit(side, x.id));
            const rest = cand.filter(x => !hidden.value.has(ccKey(side, x.id)) || lit(side, x.id));
            const hiddenIds = cand.filter(x => !rest.includes(x)).map(x => ccKey(side, x.id));
            const before = out.length;
            const mine: Slot[] = [];
            rest.forEach((x, i) => {
                const cov = (total[side].get(x.id)?.n ?? 0) / (all.length || 1);
                const slot: Slot = { side, id: x.id, name: x.name, tip: `${x.name}　覆蓋率 ${fmtCoverage(cov)}`, sep: i === 0 && before > 0 };
                out.push(slot);
                mine.push(slot);
            });
            if (!mine.length && !hiddenIds.length) continue;
            const width = Math.max(GROUP_MIN_W, mine.length * SLOT_W);
            groups.push({ side, slots: mine, hiddenIds, sep: before > 0, width, pad: width - mine.length * SLOT_W });
        }
        return { out, groups };
    });
    const resetSide = (g: { hiddenIds: string[] }) => setHidden(new Set([...hidden.value].filter(id => !g.hiddenIds.includes(id))));
    const groups = computed(() => layout.value.groups);

    const head = computed(() => {
        const p = payload.value;
        if (!p) return '';
        const active = p.activeSec === null ? '活躍 —' : `活躍 ${formatDuration(p.activeSec)}`;
        return `${p.header}　${active}／全場 ${formatDuration(p.rangeSec)}`;
    });

    // m:ss.s from the window's start; several hits often land within one second.
    const relTime = (at: number) => {
        const d = Math.max(0, at - (payload.value?.startAt ?? at));
        return `${formatMinSec(d)}.${Math.floor((d * 10) % 10)}`;
    };

    const num = (v: number | null) => (v === null ? '-' : humanReadableNumber(v));
    const fixed = (v: number | null, d: number) => (v === null ? '-' : v.toFixed(d));
    const stats = computed(() => {
        const s = payload.value?.stats;
        if (!s) return [];
        return [
            ['施放', String(s.casts)],
            ['每秒施放（活躍）', fixed(s.castsPerSec, 2)],
            ['施放間隔（平均／最長）', s.castGapAvg === null || s.castGapMax === null ? '-' : `${s.castGapAvg.toFixed(2)}／${s.castGapMax.toFixed(2)} 秒`],
            ['命中', String(s.hits)],
            ['總傷害', num(s.damage)],
            ['非爆平均', num(s.normalAvg)],
            ['爆擊平均', num(s.critAvg)],
            ['爆擊率', s.critRate === null ? '-' : `${(s.critRate * 100).toFixed(1)}%`],
            ['最高', num(s.max)],
            ['DPS（活躍）', num(s.dps)],
            ['活躍施放', String(s.activeCasts)],
            ['活躍命中', String(s.activeHits)],
            ['活躍命中率', s.activeHitRate === null ? '-' : `${(s.activeHitRate * 100).toFixed(0)}%`],
        ] as [string, string][];
    });

    return {
        payload, topH, dragging, setTopH, resetSplit, local, activeId, onChange, flushAll, activeGroup, matches,
        onlyMatch, shownHits, lit, hideCol, has, groups, resetSide, head, relTime, stats,
    };
}
