// The settings of the battle tab; the same choices as BattleSettings.vue.
import { computed, onMounted, ref, type Ref } from 'vue';
import type { EntityActor, EntityConditionState } from '@/eventActor';
import {
    addBossRaceId, autoSelectBoss, bossRaceIds, bossRacesChanged, condNameMap, HP_GUIDE_STEPS, hiddenSkillColumns,
    hiddenTargetRaces, hpGuideStep, raceNameMap, removeBossRaceId, resetBossRaces, resetSkillSettings, setAutoSelectBoss,
    setHiddenTargetRaces, setHpGuideStep, setShowCastTicks, setShowHpRuler, setShowInvincible, setShowPetSkills, setSkillColumnOrder,
    setSkillRowLimit, showCastTicks, showHpRuler, showInvincible, showPetSkills, skillColumnOrder, skillRowLimit, toggleSkillColumn,
} from '@/store';
import { ccDefaultsFingerprint, ccDiffersFromDefaults, resetCcToDefaults } from '@/desktop/tabs/battle/ccDefaults';
import { ccGroupOf, ccMenuItems, removeCc, setCcHidden, trackCc, type CcGroupKind } from '@/desktop/tabs/battle/ccGroupActions';
import { ccPickMode, setCcPickMode } from '@/desktop/tabs/battle/ccPickMode';
import { resetCCTracking } from '@/desktop/tabs/battle/ccSettings';
import { resetSkillCcList, setSkillCcList, skillCcModel } from '@/desktop/tabs/battle/skillCcSettings';
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import { ARCANA_NAMES } from '@/lib/arcanaTable';
import { matchesRaceQuery, parseRaceIdInput } from '@/lib/bossRaces';
import { availableCCs, DEFAULT_SELF_CC_LIST, reorder, reorderWithin, seenCCIds } from '@/lib/ccTracking';
import { settingsStorage } from '@/lib/settingsStorage';
import { DETAIL_COLUMNS, mergeColumnOrder } from '@/lib/skillColumns';
import { EMPTY_SKILL_CC_SEEN, type SkillCcSeen } from '@/lib/skillCcSeen';
import { ccName } from '@/lib/util';
import { at } from '../menus';
import { onActions, publish } from '../view';

interface Source {
    settingsOpen: Ref<boolean>;
    chartTarget: Readonly<Ref<EntityActor | null>>;
    selfActor: Readonly<Ref<EntityActor | null>>;
    settingsSelfHistory: Readonly<Ref<EntityConditionState[] | undefined>>;
    ccSeen: Readonly<Ref<SkillCcSeen | undefined>>;
}
type Kind = CcGroupKind;
type Owner = 'common' | number;

const RACES_SHOWN = 100;
const KINDS: Kind[] = ['boss', 'self'];
const labelOf = (id: number) => `${ccName(condNameMap.value, id)} ${id}`;
const row = (id: number, lit = false) => ({ key: `${id}`, icon: id, label: labelOf(id), lit });
const cell = (id: number) => ({ id, tip: labelOf(id) });

export function battleSettings(m: Source, active: () => boolean): void {
    const tab = ref(0);
    const o = { active: () => active() && m.settingsOpen.value, every: 0 };
    const menu = useContextMenu();
    publish('battle.settings', () => ({ open: m.settingsOpen.value, tab: tab.value, list: ccPickMode.value === 'list' }), { active, every: 0 });

    // --- 一般 ---
    const query = ref('');
    const races = computed(() => {
        const q = query.value.trim();
        const list = Object.entries(raceNameMap.value).map(([id, name]) => ({ id: Number(id), name }))
            .filter(r => matchesRaceQuery(r.name, r.id, q)).slice(0, RACES_SHOWN);
        // A bare number the table does not know can still be listed.
        const id = parseRaceIdInput(q);
        return id !== null && !(id in raceNameMap.value) ? [{ id, name: `RaceID ${id}` }, ...list] : list;
    });
    const raceRows = (ids: Iterable<number>) => [...ids].sort((a, b) => a - b).map(id => ({ key: `${id}`, label: raceNameMap.value[id] ?? `RaceID ${id}` }));
    publish('battle.general', () => (tab.value !== 0 ? null : {
        guides: HP_GUIDE_STEPS.map(v => (v === 0 ? '關閉' : `${v}%`)), guide: HP_GUIDE_STEPS.findIndex(v => v === hpGuideStep.value),
        ruler: showHpRuler.value, invincible: showInvincible.value, ticks: showCastTicks.value, auto: autoSelectBoss.value,
        bosses: raceRows(bossRaceIds.value), changed: bossRacesChanged.value, hidden: raceRows(hiddenTargetRaces.value),
        races: races.value.map(r => r.name),
    }), o);
    const setHidden = (id: number, on: boolean) => {
        const next = new Set(hiddenTargetRaces.value);
        if (on) next.add(id); else next.delete(id);
        setHiddenTargetRaces(next);
    };

    // --- DPS 圖表 CC ---
    const picks = Object.fromEntries(KINDS.map(k => [k, { seenOnly: ref(true), search: ref('') }])) as Record<Kind, { seenOnly: Ref<boolean>; search: Ref<string> }>;
    const seen = {
        boss: computed(() => (m.chartTarget.value ? seenCCIds(m.chartTarget.value.conditionHistory) : [])),
        self: computed(() => seenCCIds(m.settingsSelfHistory.value ?? m.selfActor.value?.conditionHistory ?? [])),
    };
    const offer = (tracked: number[], ids: Iterable<number>, seenOnly: boolean, search: string, defaults?: number[], tip = labelOf) => {
        const c = availableCCs({
            tracked, targetCCIds: [...ids], catalogue: seenOnly ? null : Object.keys(condNameMap.value).map(Number), search,
            nameOf: id => ccName(condNameMap.value, id), defaults,
        });
        return {
            seenOnly, more: c.overflow > 0 ? `還有 ${c.overflow} 筆，請用搜尋縮小範圍` : '',
            cells: c.list.map(id => ({ id, tip: tip(id) })), rows: c.list.map(id => row(id)),
        };
    };
    publish('battle.ccGroups', () => (tab.value !== 1 ? [] : KINDS.map(k => {
        const g = ccGroupOf(k);
        const p = picks[k];
        return {
            key: k, own: k === 'self', rows: g.tracked.map(id => row(id, !g.hidden.has(id))),
            chart: g.tracked.filter(id => !g.hidden.has(id)).map(cell), cover: g.tracked.filter(id => g.hidden.has(id)).map(cell),
            offer: offer(g.tracked, seen[k].value, p.seenOnly.value, p.search.value, k === 'self' ? DEFAULT_SELF_CC_LIST : undefined),
        };
    })), o);

    // --- 技能圖表 ---
    const names = new Map(DETAIL_COLUMNS.map(c => [c.key, c.name ?? c.label]));
    const order = computed(() => mergeColumnOrder(skillColumnOrder.value));
    publish('battle.columns', () => (tab.value !== 2 ? null : {
        limit: `${skillRowLimit.value}`, pets: showPetSkills.value,
        rows: order.value.map(key => ({ key, label: names.get(key) ?? key, checked: !hiddenSkillColumns.value.has(key) })),
    }), o);

    // --- 技能圖表 CC ---
    const owner = ref<Owner>('common');
    const addTo = ref<Kind>('boss');
    const seenOnly = ref(true);
    const search = ref('');
    const listOf = (w: Owner, k: Kind): number[] => (w === 'common' ? skillCcModel.value.common : skillCcModel.value.arcana[w])?.[k] ?? [];
    const owners: Owner[] = ['common', ...Object.keys(ARCANA_NAMES).map(Number)];
    const skillSeen = computed(() => {
        const s = m.ccSeen.value ?? EMPTY_SKILL_CC_SEEN, w = owner.value;
        if (addTo.value === 'boss') return [...s.boss];
        return w === 'common' ? [...s.common] : [...(s.arcana[w]?.keys() ?? [])];
    });
    const titleOf = (id: number) => {
        const w = owner.value;
        const n = typeof w === 'number' && addTo.value === 'self' ? m.ccSeen.value?.arcana[w]?.get(id) ?? 0 : 0;
        return n > 0 ? `${labelOf(id)}（出現在 ${n} 位${ARCANA_NAMES[w as number]}）` : labelOf(id);
    };
    publish('battle.skillCc', () => (tab.value !== 3 ? null : {
        nav: owners.map(w => ({
            key: `${w}`, label: w === 'common' ? '通用' : ARCANA_NAMES[w], icon: w === 'common' ? 0 : w, on: w === owner.value,
            count: listOf(w, 'boss').length + listOf(w, 'self').length,
        })),
        boss: listOf(owner.value, 'boss').map(id => row(id)), own: listOf(owner.value, 'self').map(id => row(id)),
        addOwn: addTo.value === 'self',
        offer: offer(listOf(owner.value, addTo.value), skillSeen.value, seenOnly.value, search.value, [], titleOf),
    }), o);

    // --- a release changed the CC defaults ---
    const SEEN_KEY = 'lastSeenCcDefaults';
    const ask = ref(false);
    publish('battle.ccReset', () => ask.value, { active, every: 0 });
    onMounted(() => {
        const now = ccDefaultsFingerprint();
        const last = settingsStorage.getItem(SEEN_KEY);
        if (last !== null && last !== now && ccDiffersFromDefaults()) ask.value = true;
        settingsStorage.setItem(SEEN_KEY, now);
    });

    type Move = { key: string; from: number; to: number };
    type At = { key: string; x: number; y: number };
    onActions('battleSet', {
        close: () => { m.settingsOpen.value = false; },
        tab: (i: number) => { tab.value = i; },
        mode: (i: number) => setCcPickMode(i === 1 ? 'list' : 'icon'),
        guide: (i: number) => setHpGuideStep(HP_GUIDE_STEPS[i]),
        ruler: setShowHpRuler, invincible: setShowInvincible, ticks: setShowCastTicks, auto: setAutoSelectBoss,
        raceQuery: (q: string) => { query.value = q; },
        bossAdd: (i: number) => addBossRaceId(races.value[i].id),
        bossRemove: (id: string) => removeBossRaceId(+id),
        bossReset: () => resetBossRaces(),
        hideAdd: (i: number) => setHidden(races.value[i].id, true),
        hideRemove: (id: string) => setHidden(+id, false),

        ccReset: () => resetCCTracking(),
        ccSort: (r: Move) => { const g = ccGroupOf(r.key as Kind); g.setTracked(reorder(g.tracked, r.from, r.to)); },
        ccSortPart: (r: Move) => {
            const [k, part] = r.key.split('/');
            const g = ccGroupOf(k as Kind);
            g.setTracked(reorderWithin(g.tracked, id => g.hidden.has(id) === (part === 'cover'), r.from, r.to));
        },
        ccChart: ([k, id]: string[]) => { const g = ccGroupOf(k as Kind); setCcHidden(g, +id, !g.hidden.has(+id)); },
        ccRemove: ([k, id]: string[]) => removeCc(ccGroupOf(k as Kind), +id),
        ccAdd: ([k, id]: string[]) => trackCc(ccGroupOf(k as Kind), +id, true),
        ccMenu: (e: At) => { const [k, id] = e.key.split('/'); menu.open(at(e), ccMenuItems(ccGroupOf(k as Kind), +id)); },
        ccSeen: ([k, on]: string[]) => { picks[k as Kind].seenOnly.value = on === 'true'; },
        ccSearch: ([k, q]: string[]) => { picks[k as Kind].search.value = q; },

        columnsReset: () => resetSkillSettings(),
        limit: (s: string) => { const n = parseInt(s, 10); if (n >= 0) setSkillRowLimit(n); },
        pets: setShowPetSkills,
        column: (key: string) => toggleSkillColumn(key),
        columnSort: (r: Move) => setSkillColumnOrder(reorder(order.value as never, r.from, r.to) as never),

        owner: (k: string) => { owner.value = k === 'common' ? k : +k; },
        skillReset: (k: string) => resetSkillCcList(owner.value, k as Kind),
        skillSort: (r: Move) => setSkillCcList(owner.value, r.key as Kind, reorder(listOf(owner.value, r.key as Kind), r.from, r.to)),
        skillRemove: ([k, id]: string[]) => setSkillCcList(owner.value, k as Kind, listOf(owner.value, k as Kind).filter(x => x !== +id)),
        skillTo: (i: number) => { addTo.value = KINDS[i]; },
        skillSeen: (on: boolean) => { seenOnly.value = on; },
        skillSearch: (q: string) => { search.value = q; },
        skillAdd: (id: string) => {
            const cur = listOf(owner.value, addTo.value);
            if (!cur.includes(+id)) setSkillCcList(owner.value, addTo.value, [...cur, +id]);
        },

        defaultsKeep: () => { ask.value = false; },
        defaultsTake: () => { resetCcToDefaults(); ask.value = false; },
    });
}
