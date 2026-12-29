// 單一技能分析 and 技能時間軸.
import { computed, ref } from 'vue';
import { GROUP_ROWS, SIDE_LABEL, diffClass, fmtDiff, pickSections } from '@/chart/views/skillGroupRows';
import { SLOT_W, useSkillView, type Slot } from '@/chart/views/useSkillView';
import { MAX_GROUPS, addGroup, moveGroup, removeGroup, type GroupCond, type SkillGroup } from '@/lib/skillAnalysis';
import type { ChartLink } from './charts';
import { chartPicker } from './chartPicker';
import { onActions, publish } from './view';

/** Rows kept ready beyond each end of what is on screen. */
const OVERSCAN = 12;

export function skillWindow({ prefix, props, setOpts }: ChartLink): void {
    const height = ref(640);
    const v = useSkillView(props, setOpts, height);
    const { payload, local, activeId } = v;
    const picker = chartPicker(prefix);
    const timeline = computed(() => !!payload.value?.skills);

    const condName = (c: GroupCond) => payload.value?.condInfo[c.ccId]?.name
        ?? payload.value?.options.find(o => o.side === c.side && o.ccId === c.ccId)?.name ?? `#${c.ccId}`;
    const slots = computed(() => {
        let x = 0;
        return v.groups.value.flatMap(g => {
            const at = x;
            x += g.width;
            return g.slots.map((slot, i) => ({ slot, x: at + i * SLOT_W }));
        });
    });
    publish(`${prefix}skill.head`, () => {
        const p = payload.value;
        if (!p) return null;
        return {
            ready: true, head: v.head.value, icon: Number(/(\d+)\.png$/.exec(p.skillIcon ?? '')?.[1] ?? 0), timeline: timeline.value,
            stats: v.stats.value.map(([label, text]) => ({ label, text })),
        };
    });
    publish(`${prefix}skill.groups`, () => {
        const s = local.value, p = payload.value;
        if (!s || !p) return null;
        const statOf = new Map(p.groupStats.map(g => [g.id, g]));
        return {
            full: s.groups.length >= MAX_GROUPS, single: s.groups.length === 1, only: v.onlyMatch.value, active: v.activeGroup.value !== undefined,
            groups: s.groups.map(g => ({
                id: g.id, name: g.name, on: g.id === activeId.value, base: g.id === s.baseId,
                conds: g.conds.map(c => ({ side: SIDE_LABEL[c.side], id: c.ccId, name: condName(c), has: c.has })),
            })),
            rows: timeline.value ? [] : GROUP_ROWS.map(r => ({
                label: r.label,
                cells: s.groups.map(g => {
                    const st = statOf.get(g.id);
                    if (!st) return { text: '', diff: '', tone: '' };
                    const d = r.diff && g.id !== s.baseId ? r.diff(st) : undefined;
                    return { text: r.val(st), diff: d === undefined ? '' : fmtDiff(d), tone: { up: 'ok', down: 'err', '': '' }[d === undefined ? '' : diffClass(d)] };
                }),
            })),
        };
    });
    publish(`${prefix}skill.split`, () => v.topH.value, { every: 0 });
    publish(`${prefix}skill.columns`, () => {
        let x = 0;
        return {
            width: v.groups.value.reduce((n, g) => n + g.width, 0),
            sides: v.groups.value.map(g => {
                const at = x;
                x += g.width;
                return { label: SIDE_LABEL[g.side], hidden: g.hiddenIds.length, x: at, sep: g.sep };
            }),
            slots: slots.value.map(({ slot: s, x: at }) => ({ id: s.id, name: s.name, tip: s.tip, x: at, sep: !!s.sep, lit: v.lit(s.side, s.id) })),
        };
    });

    const top = ref(0);
    const room = ref(20);
    publish(`${prefix}skill.list`, () => {
        const hits = v.shownHits.value, skills = payload.value?.skills;
        const n = room.value + 2 * OVERSCAN;
        const first = Math.max(0, Math.min(Math.floor(top.value) - OVERSCAN, hits.length - n));
        return {
            total: hits.length, first,
            rows: hits.slice(first, first + n).map(h => ({
                time: v.relTime(h.at), skill: skills ? h.skillId : 0, name: skills?.[h.skillId]?.name ?? '',
                damage: h.damage, crit: h.crit, delayed: h.delayed, dim: !v.matches(h),
                marks: slots.value.map(s => v.has(h, s.slot)),
            })),
        };
    });

    const patch = (id: string, f: (g: SkillGroup) => SkillGroup) => {
        const s = local.value;
        if (s) v.onChange({ ...s, groups: s.groups.map(g => (g.id === id ? f(g) : g)) });
    };
    const change = (f: (s: NonNullable<typeof local.value>) => typeof local.value) => {
        const s = local.value, next = s && f(s);
        if (next && next !== s) v.onChange(next);
    };
    const slotAt = (i: number): Slot | undefined => slots.value[i]?.slot;
    let dragFrom = 0;
    onActions(`${prefix}skill`, {
        height: (h: number) => { height.value = h; },
        // Dragging starts from what is on screen, which can be less than the limit.
        splitFrom: (h: number) => { dragFrom = h; v.dragging.value = true; },
        splitBy: (d: number) => v.setTopH(dragFrom + d, false),
        splitEnd: () => { v.dragging.value = false; v.setTopH(v.topH.value, true); },
        splitStep: (d: number) => v.setTopH(v.topH.value + d, true),
        splitReset: () => v.resetSplit(),
        // Without the table a second click on a group clears the selection.
        select: (id: string) => { activeId.value = timeline.value && id === activeId.value ? '' : id; },
        choose: (id: string) => { activeId.value = id; },
        only: (on: boolean) => { v.onlyMatch.value = on; },
        add: () => change(addGroup),
        remove: (id: string) => change(s => removeGroup(s, id)),
        base: (id: string) => change(s => ({ ...s, baseId: id })),
        move: (r: { from: number; to: number }) => change(s => moveGroup(s, r.from, r.to)),
        rename: ([id, name]: string[]) => { if (name.trim()) patch(id, g => (g.name === name.trim() ? g : { ...g, name: name.trim() })); },
        toggleCond: ([id, i]: string[]) => patch(id, g => ({ ...g, conds: g.conds.map((c, k) => (k === Number(i) ? { ...c, has: !c.has } : c)) })),
        removeCond: ([id, i]: string[]) => patch(id, g => ({ ...g, conds: g.conds.filter((_, k) => k !== Number(i)) })),
        addCond: (e: { key: string; x: number; y: number }) => picker.show({
            x: e.x, y: e.y, caption: '％ 為命中覆蓋率', empty: '沒有可選的狀態',
            sections: () => {
                const g = local.value?.groups.find(x => x.id === e.key);
                return g ? pickSections(g, payload.value?.options ?? []) : [];
            },
            pick: (side, ccId) => patch(e.key, g => (g.conds.some(c => c.side === side && c.ccId === ccId) ? g
                : { ...g, conds: [...g.conds, { side: side as GroupCond['side'], ccId, has: true }] })),
        }),
        hide: (i: number) => { const s = slotAt(i); if (s) v.hideCol(s); },
        unhide: (i: number) => { const g = v.groups.value[i]; if (g) v.resetSide(g); },
        list: ([first, n]: number[]) => { top.value = first; room.value = n; },
    });
}
