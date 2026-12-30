import { computed, ref, watch } from 'vue';
import {
    bossOnlyTarget, clearTimeRange, condNameMap, hasTimeRange, setBossOnlyTarget, setTargetSort,
    showPetSkills, skillRowLimit, targetSort, timeRangeMax, timeRangeMin,
} from '@/store';
import { chartView } from '@/desktop/tabs/battle/chartView';
import { ccGroupOf, moveCc, type CcGroupKind } from '@/desktop/tabs/battle/ccGroupActions';
import { musicTip, musicValueText } from '@/desktop/tabs/battle/musicText';
import {
    addCcItems, allSkillRows, detailLines, removeCcItems, trackableCcs, type SkillTableProps,
} from '@/desktop/tabs/battle/skillTableModel';
import type { PlayerVM } from '@/desktop/tabs/battle/battleTypes';
import { useBattleTab } from '@/desktop/tabs/battle/useBattleTab';
import { HELP, useDpsTimeline } from '@/desktop/tabs/battle/useDpsTimeline';
import { useRewards } from '@/desktop/tabs/battle/useRewards';
import { fmtAxisCompact, fmtMmSs, INVINCIBLE_NAME, LANE_COLOR_COUNT, PARTY_NAME, SERIES_COUNT } from '@/desktop/charts/dpsTimelineOption';
import { SHOT_TEXT, shotFooterText } from '@/desktop/tabs/battle/screenshot';
import { useToast } from '@/desktop/ui/useToast';
import { emitDesktop } from '@/lib/desktopBridge';
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import { arcanaTitle } from '@/lib/arcana';
import { BREAK_BOX, boxValueText } from '@/lib/ccParamSpecs';
import { fmtCoveragePct } from '@/lib/ccValues';
import { coverageColor } from '@/lib/effectTimeline';
import { clearAllAliases, hasAnyAlias, randomAlias, randomizeAll, setAlias } from '@/lib/entityAlias';
import { itemName, rewardItemName } from '@/lib/itemName';
import { limitRows } from '@/lib/skillRows';
import { nextTargetSort, TARGET_SORT_LABEL } from '@/lib/targets';
import { ccName, formatMinSec, formatThousands, getMabiNameColor, humanReadableNumber } from '@/lib/util';
import { rgb } from '../colors';
import { ccTipText } from '../ccTip';
import { at } from '../menus';
import { tipSource } from '../tips';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';
import { useSession } from '@/desktop/session';
import { battleSettings } from './battleSettings';

const BARD_ARCANA = 2;
// Coprime with LANE_COLOR_COUNT, as in the web chart.
const LANE_COLOR_STEP = 7;
/** Zooming recomputes every number in the list; a wheel or drag sends one range when it rests. */
const RANGE_DELAY_MS = 120;

/** "x y x y …": what Plot in native/src/plot.rs draws from. */
const packed = (points: readonly (readonly [number, number])[]) => points.map(p => `${Math.round(p[0])} ${Math.round(p[1])}`).join(' ');
const pct1 = (v: number) => `${(100 * v).toFixed(1)}%`;

/** The next 1, 2 or 5 times a power of ten above v, split into steps the axis shows. */
function axisTop(v: number): { top: number; step: number } {
    if (v <= 0) return { top: 1, step: 1 };
    const raw = v / 5;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw)!;
    return { top: Math.ceil(v / step) * step, step };
}

/** The web's widths, for this larger font; a column of numbers has room to spare, a summary has none. */
const columnWidth = (w: number) => Math.round(w * (w > 200 ? 1.15 : 1.05));

export const battle: TabSetup = (active, needed) => {
    const m = useBattleTab({ active: needed });
    const ctx = useContextMenu();
    const o = { active };
    battleSettings(m, active);
    const tl = useDpsTimeline({
        get entities() { return m.chartEntities.value; },
        get target() { return m.chartTarget.value; },
        get partyActors() { return m.partyActors.value; },
        get active() { return active(); },
    });

    // --- toolbar and target list ---
    const listOpen = ref(false);
    const query = ref('');
    const shownTargets = computed(() => {
        const q = query.value.trim().toLowerCase();
        return m.targetItems.value.filter(t => !q || t.title.toLowerCase().includes(q));
    });
    publish('battle.bar', () => {
        const sel = m.targetItems.value.find(t => t.value === m.targetId.value);
        const lo = timeRangeMin.value ?? 0, hi = timeRangeMax.value ?? 0, from = m.fightStartAt.value;
        const clock = (v: number) => new Date(v * 1000).toLocaleTimeString();
        return {
            target: sel?.title ?? '', hidden: m.hiddenCount.value, hasAlias: hasAnyAlias.value, arcanaHidden: m.allArcanaHidden.value,
            bossOnly: bossOnlyTarget.value, sort: TARGET_SORT_LABEL[targetSort.value], sorted: targetSort.value !== 'damage',
            filter: hasTimeRange.value ? `時間篩選：${formatMinSec(lo - from)} ~ ${formatMinSec(hi - from)}（${formatMinSec(hi - lo)}）` : '',
            filterTip: hasTimeRange.value ? `${clock(lo)} ~ ${clock(hi)}` : '',
            listOpen: listOpen.value, clearing: m.confirmClear.value,
        };
    }, o);
    publish('battle.targets', () => (listOpen.value ? shownTargets.value.map(t => ({
        id: t.value, title: t.title, boss: t.boss, on: t.value === m.targetId.value,
    })) : []), o);

    publish('battle.boss', () => {
        const b = m.bossInfo.value;
        return b && {
            name: b.name, dead: b.dead, pct: b.dead ? 'x_x' : b.hpPct === null ? '—' : `${b.hpPct.toFixed(1)}%`,
            fill: b.dead ? 0 : (b.hpPct ?? 0) / 100, life: formatThousands(b.life), max: b.maxLife ? ` / ${formatThousands(b.maxLife)}` : '',
            dealt: `已造成 ${formatThousands(b.dealt)}`, time: formatMinSec(b.fightSec ?? 0), dps: humanReadableNumber(b.partyDps),
        };
    }, o);

    // --- chart ---
    const input = tl.input;
    const legendOff = ref(new Set<string>());
    // Player toggles go back on when the lines change; the party and invincible ones stay.
    watch(tl.rebuildKey, () => { legendOff.value = new Set(); });
    const legendSel = ref({ ...chartView.legend });
    const partyOn = computed(() => legendSel.value[PARTY_NAME] === true);
    const redOn = computed(() => legendSel.value[INVINCIBLE_NAME] !== false);
    publish('battle.chart', () => {
        const i = input.value;
        if (!i) return null;
        const collapsed = chartView.collapsed.value;
        const base = { shown: true, collapsed, help: HELP };
        if (collapsed) return base;
        const lines = i.entities.map((e, k) => ({
            name: e.name, tone: k % SERIES_COUNT, on: !legendOff.value.has(e.name), points: e.points,
        }));
        if (i.partyPoints) lines.push({ name: PARTY_NAME, tone: -1, on: partyOn.value, points: i.partyPoints });
        let max = 0;
        for (const l of lines) if (l.on) for (const p of l.points) if (p[1] > max) max = p[1];
        const y = axisTop(max);
        const originMs = (i.ruler?.originSec ?? 0) * 1000;
        const marks = (i.ruler?.marks ?? []).map(k => [k.at * 1000 - originMs, k.pct] as const);
        const step = i.ruler?.guideStep ?? 25;
        const all = [...i.lanes, ...i.selfLanes];
        return {
            ...base, maxMs: i.maxMs, top: y.top,
            grid: Array.from({ length: Math.round(y.top / y.step) + 1 }, (_, k) => ({ at: k * y.step / y.top, text: fmtAxisCompact(k * y.step) })),
            lines: lines.map(l => ({ ...l, points: l.on ? packed(l.points) : '' })),
            lanes: all.map((l, k) => ({
                id: l.ccId, own: k >= i.lanes.length, tone: ((l.colorIndex ?? k) * LANE_COLOR_STEP) % LANE_COLOR_COUNT,
                runs: packed(l.points), ticks: l.ticks.map(Math.round).join(' '),
            })),
            bossLanes: i.lanes.length, selfLanes: i.selfLanes.length, bossPlus: tl.seenBoss.value !== null, selfPlus: tl.seenSelf.value !== null,
            hasRed: i.invincible.length > 0, redOn: redOn.value, red: redOn.value ? packed(i.invincible) : '',
            ruler: i.ruler?.band === false ? '' : packed(marks),
            guides: step > 0 ? marks.filter(k => k[1] % step === 0).map(k => Math.round(k[0])).join(' ') : '',
        };
    }, { active, every: 250 });

    const zoom = ref<[number, number] | null>(null);
    const before: ([number, number] | null)[] = [];
    let rest: ReturnType<typeof setTimeout> | undefined;
    function zoomTo(z: [number, number] | null) {
        const max = input.value?.maxMs ?? 0;
        if (z) z = [Math.max(0, z[0]), Math.min(max, z[1])];
        if (z && (z[1] - z[0] >= max || z[1] - z[0] < 1000)) { if (z[1] - z[0] < 1000) return; z = null; }
        zoom.value = z;
        clearTimeout(rest);
        rest = setTimeout(() => tl.onZoom(zoom.value && { startMs: zoom.value[0], endMs: zoom.value[1] }), RANGE_DELAY_MS);
    }
    watch(hasTimeRange, on => { if (!on) { zoom.value = null; before.length = 0; } });
    publish('battle.zoom', () => ({ from: zoom.value?.[0] ?? 0, to: zoom.value?.[1] ?? input.value?.maxMs ?? 1, on: zoom.value !== null }), { active, every: 0 });

    const valueAt = (points: readonly (readonly [number, number])[], ms: number) => {
        let v = 0;
        for (const p of points) { if (p[0] > ms) break; v = p[1]; }
        return v;
    };
    tipSource('battle.at', ms => {
        const i = input.value, x = Number(ms);
        if (!i) return '';
        const hp = i.hpAt?.(x);
        return [
            fmtMmSs(x), ...(hp != null ? [`BOSS 血量 ${hp.toFixed(1)}%`] : []),
            ...i.entities.filter(e => !legendOff.value.has(e.name)).map(e => `${e.name}：${formatThousands(Math.round(valueAt(e.points, x)))}`),
            ...(partyOn.value && i.partyPoints ? [`${PARTY_NAME}：${formatThousands(Math.round(valueAt(i.partyPoints, x)))}`] : []),
            ...[...i.lanes, ...i.selfLanes].map(l => `${l.name}${valueAt(l.points, x) ? '' : '（未啟用）'}`),
        ].join('\n');
    });
    // key: group:id, optionally with the player and skill of a chip.
    tipSource('battle.cc', key => {
        const [group, id, pid, skill] = key.split('/');
        const kind = group as CcGroupKind;
        if (!pid) return ccTipText(Number(id), tl.values.value[kind].get(Number(id)), group === 'box' ? '' : '右鍵選單，拖曳排序');
        const c = chips.get(`${pid}/${skill}/${kind}/${id}`);
        return ccTipText(Number(id), m.ccValuesById.value[pid]?.[kind].get(Number(id)),
            c && `${ccName(condNameMap.value, Number(id))}：${c.covered} / ${c.total} 下（${pct1(c.total ? c.covered / c.total : 0)}）`);
    });

    publish('battle.coverage', () => ({
        parts: tl.groups.value.flatMap(g => [g.rows.filter(r => r.onChart), g.rows.filter(r => !r.onChart)]
            .filter(p => p.length > 0).map((rows, k) => ({
                own: g.key === 'self', first: k === 0,
                cells: rows.map(r => ({ id: r.ccId, text: fmtCoveragePct(r.pct), tone: r.color, tipKey: `battle.cc:${g.key}/${r.ccId}` })),
            }))),
        box: m.chartTarget.value ? BREAK_BOX.map(b => {
            const text = boxValueText(b, tl.values.value.boss.get(b.ccId)?.values);
            return { id: b.ccId, text, tone: text === '0' ? 'none' : b.ccId === 1166 ? 'ok' : 'number', tipKey: `battle.cc:boss/${b.ccId}` };
        }) : [],
    }), o);

    // --- players ---
    const tableOf = (p: PlayerVM): SkillTableProps => ({
        vm: p, columns: m.columns.value, limit: skillRowLimit.value, showAll: m.showAllSkills.value.has(p.realName),
        showPet: showPetSkills.value, minAt: timeRangeMin.value, maxAt: timeRangeMax.value, skillName: m.skillName,
        detailed: m.isDetailed(p.realName), historyOf: m.historyOfById.value[p.id], seen: m.seenById.value[p.id] ?? m.NO_SEEN,
    });
    /** Hits under each shown coverage chip, for its tooltip. */
    const chips = new Map<string, { covered: number; total: number }>();
    function skillsOf(p: PlayerVM) {
        const t = tableOf(p);
        const rows = allSkillRows(t);
        const shown = limitRows(rows, t.limit, t.showAll).rows;
        const lines = detailLines(t, shown);
        return {
            more: t.limit > 0 && rows.length > t.limit ? (t.showAll ? `收合（顯示前 ${t.limit} 個）` : `顯示全部 ${rows.length} 個技能`) : '',
            skills: shown.map(r => ({
                id: r.skillId, name: r.name, count: `${r.count}`, cells: t.columns.map(c => String(r.cells[c.key] ?? '')),
                total: humanReadableNumber(r.damage), dps: humanReadableNumber(r.dps),
                active: r.activeDps === null ? '-' : humanReadableNumber(r.activeDps), share: pct1(r.share), fill: r.share, tone: rgb(getMabiNameColor(r.name)),
                groups: (lines.get(r.skillId)?.[0].sections ?? []).map(s => ({
                    own: s.key === 'self',
                    chips: s.chips.map(c => {
                        const v = c.total > 0 ? 100 * c.covered / c.total : 0;
                        chips.set(`${p.id}/${r.skillId}/${s.key}/${c.ccId}`, c);
                        return { id: c.ccId, text: c.total ? fmtCoveragePct(v) : '', tone: coverageColor(Math.round(v)), tipKey: `battle.cc:${s.key}/${c.ccId}/${p.id}/${r.skillId}` };
                    }),
                })),
            })),
        };
    }
    publish('battle.players', () => {
        chips.clear();
        const colors = new Map(m.chartEntities.value.map((e, k) => [e.id, k % SERIES_COUNT]));
        return {
            extra: m.players.value.some(p => m.isOpen(p.realName)) ? m.columns.value.reduce((n, c) => n + columnWidth(c.width) + 6, 1) : 0,
            columns: m.columns.value.map(c => ({ label: c.label, tip: c.full ?? c.label, w: columnWidth(c.width) })),
            rows: m.players.value.map(p => {
                const open = m.isOpen(p.realName), c = p.music;
                return {
                    id: p.id, name: p.name, open, detailed: m.isDetailed(p.realName), editing: m.editingName.value === p.realName,
                    arcana: p.arcanaHidden ? 0 : p.arcana ?? 0,
                    arcanaTip: p.arcanaHidden ? '秘法已隱藏，點擊顯示' : `${arcanaTitle(p.arcana)}（點擊隱藏）`, hasCondition: p.hasCondition,
                    music: c.kind === 'present' ? c.ccId : 0, musicText: musicValueText(c), musicDim: c.kind === 'present' && !c.isOn,
                    musicChanged: c.kind === 'present' && c.songChanged, musicTip: musicTip(c, m.fightStartAt.value, p.arcana === BARD_ARCANA) ?? '',
                    time: formatMinSec(p.spanSec), total: humanReadableNumber(p.total), dps: humanReadableNumber(p.dps),
                    active: p.activeDps === null ? '-' : humanReadableNumber(p.activeDps), share: pct1(p.share), fill: p.share,
                    series: colors.get(p.id) ?? -1, tone: rgb(getMabiNameColor(p.name)),
                    ...(open ? skillsOf(p) : { more: '', skills: [] }),
                };
            }),
        };
    }, o);

    // --- rewards ---
    const rw = useRewards({
        get players() { return m.rewardPlayers.value; }, get fighters() { return m.rewardFighters.value; },
        get from() { return m.rewardFrom.value; }, get to() { return m.rewardTo.value; }, get waiting() { return m.rewardWaiting.value; },
    });
    const rewardsOpen = ref(false);
    type Drop = { ItemClass: number; Count: number; Enchant?: number };
    // A cheque's count is its amount, not a stack size.
    const drop = (it: Drop) => ({ id: it.ItemClass, count: it.ItemClass !== 2004 && it.Count > 1 ? `${it.Count}` : '', tip: rewardItemName(it.ItemClass, it.Enchant) });
    publish('battle.rewards', () => (!rw.visible.value ? null : {
        shown: true, open: rewardsOpen.value, waiting: !rw.party.value,
        party: (rw.party.value?.Items ?? []).map(it => ({ ...drop(it), name: itemName(it.ItemClass), winner: rw.winnerText(it.Winner), won: !!it.Winner })),
        sum: rw.personalSum.value.map(s => drop({ ItemClass: s.cls, Count: s.count, Enchant: s.enchant })),
        title: `個人寶箱 · ${rw.opened.value} / ${rw.roster.value.length} 人開了`,
        people: rw.chests.value.length ? rw.roster.value.map(p => ({
            name: p.name, opened: !!rw.chestOf(p.id), items: (rw.chestOf(p.id)?.Items ?? []).map(drop),
        })) : [],
    }), o);

    // --- the ＋ box: CCs seen in the fight that can be added ---
    type Pop = { x: number; y: number; groups: () => { title: string; kind: CcGroupKind; ids: number[] }[]; pick: (kind: CcGroupKind, id: number, x: number, y: number) => void };
    const pop = ref<Pop | null>(null);
    const nameOf = (id: number) => `${ccName(condNameMap.value, id)} ${id}`;
    publish('battle.pop', () => pop.value && {
        shown: true, x: pop.value.x, y: pop.value.y,
        groups: pop.value.groups().map(g => ({ title: g.title, own: g.kind === 'self', cells: g.ids.map(id => ({ id, tip: nameOf(id) })) })),
    }, { active, every: 0 });

    const player = (id: string) => m.players.value.find(p => p.id === id);
    const withPlayer = (id: string, f: (p: PlayerVM) => void) => { const p = player(id); if (p) f(p); };
    type At = { key: string; x: number; y: number };
    onActions('battle', {
        targets: (open: boolean) => { listOpen.value = open; query.value = ''; },
        query: (q: string) => { query.value = q; },
        target: (id: string) => { m.targetId.value = id; listOpen.value = false; },
        hideTarget: (id: string) => m.hideTarget(id),
        targetMenu: (e: At) => m.targetMenu(at(e), e.key),
        restoreTargets: () => m.restoreTargets(),
        bossOnly: () => setBossOnlyTarget(!bossOnlyTarget.value),
        sort: () => setTargetSort(nextTargetSort(targetSort.value)),
        randomNames: () => randomizeAll([...m.realNames.value]),
        restoreNames: () => clearAllAliases(),
        arcanaAll: () => m.toggleAllArcana(),
        settings: () => { m.settingsOpen.value = true; },
        clear: () => { m.confirmClear.value = true; },
        clearCancel: () => { m.confirmClear.value = false; },
        clearOk: () => m.clearAll(),
        unfilter: () => clearTimeRange(),
        collapse: () => { chartView.collapsed.value = !chartView.collapsed.value; },
        legend: (name: string) => {
            if (name === PARTY_NAME || name === INVINCIBLE_NAME) {
                legendSel.value = { ...legendSel.value, [name]: name === PARTY_NAME ? !partyOn.value : !redOn.value };
                chartView.legend = legendSel.value;
            } else {
                const next = new Set(legendOff.value);
                if (!next.delete(name)) next.add(name);
                legendOff.value = next;
            }
        },
        zoom: (r: number[]) => zoomTo([r[0], r[1]]),
        zoomBox: (r: number[]) => { before.push(zoom.value); zoomTo([r[0], r[1]]); },
        zoomBack: () => zoomTo(before.pop() ?? null),
        ccMenu: (e: At) => { const [g, id] = e.key.split('/'); tl.onLaneMenu(g as CcGroupKind, Number(id), at(e)); },
        ccMove: (r: { key: string; from: number; to: number }) => moveCc(ccGroupOf(r.key as CcGroupKind), r.from, r.to),
        plus: (e: At) => {
            const [g, where] = e.key.split('/');
            const kind = g as CcGroupKind, strip = where === 'strip';
            pop.value = {
                x: e.x, y: e.y,
                groups: () => [{ title: `${kind === 'boss' ? 'BOSS 身上' : '自身'}出現過${strip ? '（僅覆蓋率）' : ''}`, kind, ids: tl.candidatesOf(kind) }],
                pick: (k, id) => { tl.addCc(k, id, strip); pop.value = null; },
            };
        },
        skillPlus: (e: At) => withPlayer(e.key, p => {
            pop.value = {
                x: e.x, y: e.y,
                groups: () => {
                    const c = trackableCcs(tableOf(player(e.key) ?? p));
                    return [{ title: 'BOSS 身上出現過', kind: 'boss', ids: c.boss }, { title: '這個角色身上出現過', kind: 'self', ids: c.self }];
                },
                pick: (k, id, x, y) => ctx.open(at({ x, y }), addCcItems(p.arcana, k, id)),
            };
        }),
        popPick: (e: At) => { const [k, id] = e.key.split('/'); pop.value?.pick(k as CcGroupKind, Number(id), e.x, e.y); },
        popClose: () => { pop.value = null; },
        toggle: (id: string) => withPlayer(id, p => m.toggleOpen(p.realName)),
        arcana: (id: string) => m.toggleArcana(id),
        timeline: (id: string) => withPlayer(id, m.openTimeline),
        skillTimeline: (id: string) => withPlayer(id, m.openSkillTimeline),
        menu: (e: At) => withPlayer(e.key, p => m.playerMenu(at(e), p)),
        rename: (id: string) => withPlayer(id, p => { m.editingName.value = p.realName; }),
        renamed: ([id, name]: string[]) => withPlayer(id, p => {
            if (m.editingName.value !== p.realName) return;
            m.editingName.value = null;
            setAlias(p.realName, name);
        }),
        renameCancel: () => { m.editingName.value = null; },
        randomName: (id: string) => withPlayer(id, p => randomAlias(p.realName, [...m.realNames.value])),
        detailed: ([id, on]: string[]) => withPlayer(id, p => m.setDetailed(p.realName, on === 'true')),
        showAll: (id: string) => withPlayer(id, p => m.toggleShowAll(p.realName)),
        hits: ([id, skill]: string[]) => withPlayer(id, p => m.openSkillHits(p, Number(skill))),
        skillMenu: (e: At) => {
            const [id, skill] = e.key.split('/');
            withPlayer(id, p => {
                const row = allSkillRows(tableOf(p)).find(r => r.skillId === Number(skill));
                if (row) m.skillMenu(at(e), p, row);
            });
        },
        chipMenu: (e: At) => {
            const [kind, cc, id] = e.key.split('/');
            withPlayer(id, p => {
                const items = removeCcItems(p.arcana, kind as CcGroupKind, Number(cc));
                if (items.length) ctx.open(at(e), items);
            });
        },
        shot: () => {
            const client = useSession().source.value?.ClientVersion;
            void emitDesktop('host:shot', { context: m.shotContext.value, note: shotFooterText(__APP_VERSION__, new Date(), client) });
        },
        shotDone: (ok: boolean) => useToast().show(ok ? SHOT_TEXT.clipboard : SHOT_TEXT.failed),
        rewards: () => { rewardsOpen.value = !rewardsOpen.value; },
    });
    return m;
};
