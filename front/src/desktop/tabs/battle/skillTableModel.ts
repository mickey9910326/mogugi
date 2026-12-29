import type { EntityConditionState, EntityDamage } from '@/eventActor';
import { ARCANA_NAMES, type ArcanaId } from '@/lib/arcanaTable';
import type { CcValueSummary } from '@/lib/ccValues';
import { CC_MERGE_MAP } from '@/lib/effectTimeline';
import { plusCandidates } from '@/lib/skillCcCandidates';
import { skillCcCoverage, type CcCover } from '@/lib/skillCcCoverage';
import { effectiveSkillCcs } from '@/lib/skillCcLists';
import type { DetailColumn } from '@/lib/skillColumns';
import { buildSkillRows, type SkillRow } from '@/lib/skillRows';
import type { MenuItem } from '../../ui/useContextMenu';
import type { PlayerVM } from './battleTypes';
import { setSkillCcList, skillCcModel } from './skillCcSettings';

export interface SkillTableProps {
    vm: PlayerVM;
    columns: DetailColumn[];
    /** 0 = unlimited */
    limit: number;
    showAll: boolean;
    showPet: boolean;
    minAt: number | null;
    maxAt: number | null;
    skillName: (id: number) => string;
    /** 詳細 mode: a detail block under each skill row. */
    detailed: boolean;
    /** Boss history for the hit's target, or the player's own for common/arcana. */
    historyOf: (section: 'boss' | 'self', hit: EntityDamage) => EntityConditionState[];
    /** CCs seen in the fight on the targets hit / on the player; unseen ones are hidden. */
    seen: { boss: Set<number>; self: Set<number> };
    /** CC value summaries for the tooltips, built once per player and range. */
    values?: { boss: Map<number, CcValueSummary>; self: Map<number, CcValueSummary> };
}

export interface DetailLine {
    key: string;
    label: string;
    /** Chip groups, drawn left to right with a divider between. A chip with total 0 is an empty slot. */
    sections: { key: string; chips: CcCover[] }[];
}

export const allSkillRows = (p: SkillTableProps): SkillRow[] => buildSkillRows({
    damages: p.vm.damages,
    skillUses: p.vm.skillUses,
    showPet: p.showPet,
    minAt: p.minAt,
    maxAt: p.maxAt,
    skillName: p.skillName,
    playerSpanSec: p.vm.spanSec,
    activeSec: p.vm.activeSec,
    excluded: p.vm.excluded,
    totalDamage: p.vm.total,
});

const canon = (id: number) => CC_MERGE_MAP[id] ?? id;
// A player's merged lists (通用 + 秘法).
const effective = (p: SkillTableProps) => effectiveSkillCcs(skillCcModel.value, p.vm.arcana || null);

/** The CC coverage under each skill row. Every row gets every slot, so the same CC lines up down the table. */
export function detailLines(p: SkillTableProps, rows: SkillRow[]): Map<number, DetailLine[]> {
    const out = new Map<number, DetailLine[]>();
    if (!p.detailed) return out;
    const lists = effective(p);
    // Only what was seen in this player's fight.
    const defs = (['boss', 'self'] as const)
        .map(key => ({ key, ids: lists[key].filter(id => p.seen[key].has(canon(id))) }))
        .filter(d => d.ids.length > 0);
    for (const row of rows) {
        const sections = defs.map(d => ({
            key: d.key,
            chips: skillCcCoverage({ hits: row.hits, ccIds: d.ids, historyOf: h => p.historyOf(d.key, h) }),
        }));
        // Always present so the ＋ stays reachable even with nothing tracked yet.
        out.set(row.skillId, [{ key: 'cc', label: 'CC 覆蓋', sections }]);
    }
    return out;
}

/** CCs seen in the fight that the lists do not track yet. */
export function trackableCcs(p: SkillTableProps) {
    const lists = effective(p);
    return plusCandidates({ targetSeen: p.seen.boss, selfSeen: p.seen.self, boss: lists.boss, common: lists.self, arcana: null });
}

const arcanaName = (arcana: number | null) => (arcana ? ARCANA_NAMES[arcana as ArcanaId] : undefined);
const KIND_LABEL = { boss: 'BOSS', self: '自身' } as const;

export function addCcItems(arcana: number | null, kind: 'boss' | 'self', id: number): MenuItem[] {
    const m = skillCcModel.value;
    const items: MenuItem[] = [
        { label: '加到通用', action: () => setSkillCcList('common', kind, [...m.common[kind], id]) },
    ];
    const name = arcanaName(arcana);
    if (name && arcana) {
        items.push({ label: `加到〈${name}〉`, action: () => setSkillCcList(arcana, kind, [...(m.arcana[arcana]?.[kind] ?? []), id]) });
    }
    return items;
}

export function removeCcItems(arcana: number | null, kind: 'boss' | 'self', id: number): MenuItem[] {
    const m = skillCcModel.value;
    const drop = (l: number[]) => l.filter(x => canon(x) !== canon(id));
    const has = (l: number[]) => l.some(x => canon(x) === canon(id));
    const items: MenuItem[] = [];
    if (has(m.common[kind])) {
        items.push({ label: `從通用 ${KIND_LABEL[kind]} 移除`, action: () => setSkillCcList('common', kind, drop(m.common[kind])) });
    }
    if (arcana && has(m.arcana[arcana]?.[kind] ?? [])) {
        items.push({
            label: `從〈${arcanaName(arcana) ?? ''}〉${KIND_LABEL[kind]} 移除`,
            action: () => setSkillCcList(arcana, kind, drop(m.arcana[arcana]?.[kind] ?? [])),
        });
    }
    return items;
}
