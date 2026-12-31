import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { EntityActor, EntityConditionState } from '@/eventActor';
import {
    actorManager, condNameMap, hpGuideStep, isBossRace, showCastTicks, showHpRuler, showInvincible, region, setTimeRange,
    clearTimeRange, timeRangeMin, timeRangeMax,
} from '@/store';
import { clipToWindow } from '@/lib/conditionCoverage';
import { ccValueSummaries, type CcValueSummary } from '@/lib/ccValues';
import { rollingDamageSeries } from '@/lib/dpsSeries';
import { ccIconUrl, ccName } from '@/lib/util';
import { invincibleOf } from '@/lib/activeDps';
import { bossInfoOf } from '@/lib/bossInfo';
import { hpCrossings, hpCurve, hpPctAt } from '@/lib/hpRuler';
import { ccSeenIn } from '@/lib/skillCcCoverage';
import { untrackedSeen } from '@/lib/skillCcCandidates';
import { BARDSONG_CC_ID } from '@/lib/bardsongTrack';
import {
    buildSelfHistory, castTicks, coverageRows, fightOwner, fightSpan, laneIds, laneSeries, runStartTicks, type CoverageRow, type DpsEntity,
} from '@/lib/effectTimeline';
import { chartView } from './chartView';
import { dpsTimelineHeight, INVINCIBLE_NAME, laneIconTops, MAX_POINTS, PARTY_NAME, plusTops } from '../../charts/dpsTimelineOption';
import { useContextMenu } from '../../ui/useContextMenu';
import { ccGroupOf, ccMenuItems, type CcGroupKind } from './ccGroupActions';
import {
    chartHiddenCCIds, selfChartHiddenCCIds, selfTrackedCCIds, setChartHiddenCCIds, setSelfChartHiddenCCIds, laneColorOrder,
    setSelfTrackedCCIds, setTrackedCCIds, trackedCCIds,
} from './ccSettings';
import type { TimelineInput } from '../../charts/dpsTimelineOption';

const WINDOW_SEC = 15;
const UPDATE_INTERVAL_MS = 250;

export const HELP = [
    'Ctrl＋滾輪：縮放時間　拖曳圖表：平移',
    '右上角：框選縮放／還原縮放；縮放後下方數字只算該區段',
    '右鍵狀態列或覆蓋率圖示：時間軸與覆蓋率／僅覆蓋率／移除',
    '拖曳狀態列或覆蓋率圖示：調整順序',
    '＋：加入這場出現過的 CC',
].join('\n');

/** What the DPS chart and the coverage strip show, without how they are drawn. */
export function useDpsTimeline(props: {
    /** Damage per player, not narrowed by the zoom range (zoom is a view over the whole fight). */
    entities: DpsEntity[];
    target: EntityActor | null;
    partyActors: EntityActor[];
    /** While false nothing is drawn, so nothing is built. */
    active?: boolean;
}) {
    const input = shallowRef<Omit<TimelineInput, 'tokens'> | null>(null);
    type Values = Map<number, CcValueSummary>;
    const groups = shallowRef<{ key?: 'boss' | 'self'; label: string; accent?: boolean; rows: CoverageRow[]; values: Values }[]>([]);
    // Each CC's highest readings in the selected range, per group: the CC tooltips and 破防保最高.
    const values = shallowRef<{ boss: Values; self: Values }>({ boss: new Map(), self: new Map() });
    const laneCount = ref(0);
    const selfCount = ref(0);
    const rebuildKey = ref('');
    // CC of each timeline lane in drawing order, for the icon hit boxes.
    const laneCcs = shallowRef<{ group: CcGroupKind; id: number }[]>([]);
    // CCs seen in the fight per group (canonical ids); null = the group is not shown.
    const seenBoss = shallowRef<Set<number> | null>(null);
    const seenSelf = shallowRef<Set<number> | null>(null);
    // Absolute second that x = 0 maps to; the zoom event converts back with it.
    let origin = 0;
    // What the coverage strip needs, kept so a range change recomputes it without rebuilding the chart.
    let coverageInput: { boss: EntityConditionState[]; self: EntityConditionState[] | null; start: number; end: number } | null = null;

    // Coverage over the selected time range when there is one, else the whole fight.
    function buildCoverage() {
        const c = coverageInput;
        if (!c) { groups.value = []; values.value = { boss: new Map(), self: new Map() }; return; }
        const start = Math.max(c.start, timeRangeMin.value ?? c.start);
        const end = Math.min(c.end, timeRangeMax.value ?? c.end);
        const rows = (tracked: number[], chartHidden: Set<number>, history: EntityConditionState[]) =>
            end > start ? coverageRows({ tracked, chartHidden, history, start, end }) : [];
        const v = { boss: ccValueSummaries(c.boss, start, end), self: c.self ? ccValueSummaries(c.self, start, end) : new Map() };
        values.value = v;
        groups.value = [
            { key: 'boss' as const, label: 'BOSS', rows: rows(trackedCCIds.value, chartHiddenCCIds.value, c.boss), values: v.boss },
            { key: 'self' as const, label: '自身', rows: c.self ? rows(selfTrackedCCIds.value, selfChartHiddenCCIds.value, c.self) : [], accent: true, values: v.self },
        ].filter(g => g.rows.length > 0);
    }

    // The merged list is kept until something was added: a new list costs a new index of it all.
    let selfMemo: { of: unknown[]; history: EntityConditionState[] } | null = null;
    function selfHistoryOf(self: EntityActor | undefined): EntityConditionState[] {
        const { bardsongEvents, bardsongPulses, ownerHistory: owners } = actorManager.value;
        const of = [self, self?.conditionHistory, ...[self?.conditionHistory ?? [], bardsongEvents, bardsongPulses, owners].map(l => l.length)];
        if (!selfMemo || of.some((v, i) => v !== selfMemo!.of[i])) {
            selfMemo = { of, history: buildSelfHistory({ self, bardsongEvents, bardsongPulses, owners }) };
        }
        return selfMemo.history;
    }

    function build() {
        const span = fightSpan(props.entities);
        if (!span) {
            input.value = null; groups.value = []; values.value = { boss: new Map(), self: new Map() }; coverageInput = null; laneCount.value = 0; selfCount.value = 0; rebuildKey.value = ''; laneCcs.value = [];
            seenBoss.value = null; seenSelf.value = null;
            return;
        }
        origin = span.start;
        const maxMs = (span.end - span.start) * 1000;
        const am = actorManager.value;
        // BOSS lanes read the target only; 覺醒/戰吼 are 自身 buffs.
        const merged = props.target?.conditionHistory ?? [];
        // Scoped to the fight; clipping seeds the start with the state already active.
        const history = clipToWindow(merged, span.start, span.end);
        const tracked = trackedCCIds.value;
        const ids = laneIds(tracked, chartHiddenCCIds.value, history);

        // The local player at the fight start; no self section when unknown.
        const owner = fightOwner(am.ownerHistory, span.start);
        const selfActor = owner ? am.entityMap[owner] : undefined;
        const selfFull = selfHistoryOf(selfActor);
        const selfHistory = selfActor ? clipToWindow(selfFull, span.start, span.end) : [];
        const selfIds = selfActor ? laneIds(selfTrackedCCIds.value, selfChartHiddenCCIds.value, selfHistory) : [];
        coverageInput = { boss: merged, self: selfActor ? selfFull : null, start: span.start, end: span.end };
        buildCoverage();

        // Window centred on each point (lib/dpsSeries); stride keeps every line within MAX_POINTS.
        const stride = Math.max(1, Math.ceil(maxMs / 1000 / MAX_POINTS));
        const colorOrder = laneColorOrder();
        const colorIndex = (id: number) => colorOrder.indexOf(id);
        const lanes = ids.map(id => ({
            ccId: id,
            name: ccName(condNameMap.value, id),
            icon: ccIconUrl(region.value, id),
            points: laneSeries(history, id, span.start, span.end),
            colorIndex: colorIndex(id),
            ticks: showCastTicks.value ? castTicks(props.target?.casts ?? [], id, span.start, span.start, span.end) : [],
        })).filter(l => l.points.length > 0);
        const selfLanes = selfActor ? selfIds.map(id => ({
            ccId: id,
            name: ccName(condNameMap.value, id),
            icon: ccIconUrl(region.value, id),
            points: laneSeries(selfHistory, id, span.start, span.end),
            colorIndex: colorIndex(id),
            ticks: !showCastTicks.value ? []
                : id === BARDSONG_CC_ID
                    ? runStartTicks(selfHistory, id, span.start, span.start, span.end)
                    : castTicks(selfActor.casts, id, span.start, span.start, span.end),
        })).filter(l => l.points.length > 0) : [];
        seenBoss.value = props.target ? ccSeenIn(merged, span.start, span.end) : null;
        seenSelf.value = selfActor ? ccSeenIn(selfFull, span.start, span.end) : null;
        laneCount.value = lanes.length;
        selfCount.value = selfLanes.length;
        laneCcs.value = [
            ...lanes.map(l => ({ group: 'boss' as const, id: l.ccId })),
            ...selfLanes.map(l => ({ group: 'self' as const, id: l.ccId })),
        ];
        rebuildKey.value = props.entities.map(e => e.name).join(',') + '|' + lanes.map(l => l.ccId).join(',')
            + '|' + selfLanes.map(l => l.ccId).join(',') + '|' + hpGuideStep.value
            + '|' + [showCastTicks.value, showHpRuler.value, showInvincible.value].join(',');
        const invincible = (showInvincible.value ? invincibleOf(props.target?.conditionHistory, span.end) : [])
            .map(([a, b]) => [(a - span.start) * 1000, (b - span.start) * 1000] as [number, number]);
        // Only for a boss with HP data, i.e. when the boss info bar is shown.
        const t = props.target;
        const hasHp = bossInfoOf({
            target: t, isBoss: isBossRace, name: '', dealt: 0, at: null, stats: { fightSec: null, partyDps: 0 },
        }) !== null;
        const curve = hasHp ? hpCurve({
            lifeHistory: t?.lifeHistory ?? [], damages: props.entities.flatMap(e => e.damages),
            maxLife: t?.maxLife ?? 0, start: span.start, end: span.end, downAt: t?.downAt,
        }) : [];
        const marks = hpCrossings(curve);
        input.value = {
            ruler: marks.length ? { marks, originSec: span.start, guideStep: hpGuideStep.value, band: showHpRuler.value } : undefined,
            hpAt: curve.length ? ms => hpPctAt(curve, span.start + ms / 1000) : undefined,
            partyPoints: rollingDamageSeries(props.entities.flatMap(e => e.damages), span.start, WINDOW_SEC, stride),
            entities: props.entities.map(e => ({
                name: e.name, points: rollingDamageSeries(e.damages, span.start, WINDOW_SEC, stride),
            })),
            legendSelected: chartView.legend, lanes, selfLanes, invincible, maxMs,
            selfTitle: '自身', reserveSelfRow: seenSelf.value !== null,
        };
    }

    // Legend toggles must survive rebuilds (setOption resets them). Only the party
    // line and the invincible tint are kept; player toggles reset per rebuild.
    function onLegend(sel: Record<string, boolean>) {
        chartView.legend = { [PARTY_NAME]: sel[PARTY_NAME] === true, [INVINCIBLE_NAME]: sel[INVINCIBLE_NAME] !== false };
        build();
    }
    function selfCastsLen(): number {
        const am = actorManager.value;
        const start = fightSpan(props.entities)?.start;
        return start === undefined ? 0 : am.entityMap[fightOwner(am.ownerHistory, start)]?.casts.length ?? 0;
    }

    // Throttled to 250 ms; the first build is immediate. A layout change (names or
    // lanes) shows up in rebuildKey, which makes EChart rebuild with notMerge.
    let timer = 0;
    function schedule() {
        if (timer || props.active === false) return;
        if (!input.value) { build(); return; }
        timer = setTimeout(() => { timer = 0; build(); }, UPDATE_INTERVAL_MS);
    }
    watch(
        [() => props.active !== false && props.entities, () => props.active, () => props.target, () => props.partyActors,
            () => actorManager.value.bardsongEvents.length, () => actorManager.value.bardsongPulses.length,
            () => actorManager.value.ownerHistory.length,
            () => props.target?.casts.length, () => selfCastsLen(),
            () => props.target?.lifeHistory.length, () => props.target?.conditionHistory.length, () => props.target?.downAt,
            () => props.partyActors.reduce((n, a) => n + a.casts.length, 0),
            trackedCCIds, chartHiddenCCIds, selfTrackedCCIds, selfChartHiddenCCIds, condNameMap, hpGuideStep,
            showCastTicks, showHpRuler, showInvincible],
        schedule, { immediate: true },
    );
    onBeforeUnmount(() => { if (timer) clearTimeout(timer); });

    function onZoom(r: { startMs: number; endMs: number } | null) {
        if (r === null) clearTimeRange();
        else setTimeRange(origin + r.startMs / 1000, origin + r.endMs / 1000);
    }

    watch([timeRangeMin, timeRangeMax], buildCoverage);

    const height = computed(() => dpsTimelineHeight(laneCount.value, selfCount.value, seenSelf.value !== null));
    const tops = computed(() => plusTops(laneCount.value, selfCount.value));
    const laneHits = computed(() => {
        const t = laneIconTops(laneCount.value, selfCount.value);
        return laneCcs.value.map((l, k) => ({ ...l, top: t[k], key: `${l.group}:${l.id}` }));
    });
    const menu = useContextMenu();
    const onLaneMenu = (group: CcGroupKind, id: number, e: MouseEvent) => menu.open(e, ccMenuItems(ccGroupOf(group), id));

    /** CCs seen in the fight that a group does not track yet. */
    const candidatesOf = (group: 'boss' | 'self'): number[] => {
        const pick = (seen: Set<number> | null, tracked: number[]) => seen ? untrackedSeen(seen, tracked) : [];
        return group === 'self'
            ? pick(seenSelf.value, selfTrackedCCIds.value) : pick(seenBoss.value, trackedCCIds.value);
    };
    /** Tracks a CC picked from the ＋ of a group, on the chart or on the strip. */
    function addCc(group: 'boss' | 'self', id: number, stripPick: boolean) {
        // From the strip: coverage-only, so hide the lane. From the chart: un-hide it (else no lane appears).
        if (group === 'self') {
            setSelfTrackedCCIds([...selfTrackedCCIds.value, id]);
            if (stripPick) setSelfChartHiddenCCIds(new Set([...selfChartHiddenCCIds.value, id]));
            else if (selfChartHiddenCCIds.value.has(id)) setSelfChartHiddenCCIds(new Set([...selfChartHiddenCCIds.value].filter(x => x !== id)));
        } else {
            setTrackedCCIds([...trackedCCIds.value, id]);
            if (stripPick) setChartHiddenCCIds(new Set([...chartHiddenCCIds.value, id]));
            else if (chartHiddenCCIds.value.has(id)) setChartHiddenCCIds(new Set([...chartHiddenCCIds.value].filter(x => x !== id)));
        }
    }
    return {
        input, groups, values, rebuildKey, seenBoss, seenSelf, height, tops, laneHits, onLaneMenu, onLegend, onZoom, candidatesOf, addCc,
    };
}
