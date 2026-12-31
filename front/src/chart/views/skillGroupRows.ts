import { fmtCoverage, type CondSide, type GroupStats, type SkillGroup } from '@/lib/skillAnalysis';
import type { SkillCondOption } from '@/desktop/windows/skillPayload';
import { ccIconUrl, humanReadableNumber } from '@/lib/util';
import type { PickerSection } from './pickerTypes';

export const SIDE_LABEL: Record<CondSide, string> = { self: '自身', target: '目標' };

const fmtNum = (v: number | null) => (v === null ? '—' : humanReadableNumber(v));
const fmtPct = (v: number | null, digits = 0) => (v === null ? '—' : `${(v * 100).toFixed(digits)}%`);
export function fmtDiff(d: number | null): string {
    if (d === null) return '—';
    const p = Math.round(d * 100) || 0;
    return `${p > 0 ? '+' : ''}${p}%`;
}
export const diffClass = (d: number | null) => (d === null || Math.round(d * 100) === 0 ? '' : d > 0 ? 'up' : 'down');

/** The lines of the table that compares the groups. */
export const GROUP_ROWS: { label: string; val: (s: GroupStats) => string; diff?: (s: GroupStats) => number | null }[] = [
    { label: '命中', val: (s: GroupStats) => String(s.hits) },
    { label: '施放', val: (s: GroupStats) => String(s.casts) },
    { label: '非爆平均', val: (s: GroupStats) => fmtNum(s.normalAvg), diff: (s: GroupStats) => s.normalDiff },
    { label: '爆擊平均', val: (s: GroupStats) => fmtNum(s.critAvg), diff: (s: GroupStats) => s.critDiff },
    { label: '爆擊率', val: (s: GroupStats) => fmtPct(s.critRate, 1) },
    { label: '最高', val: (s: GroupStats) => fmtNum(s.max) },
    { label: '占總傷害', val: (s: GroupStats) => fmtPct(s.share) },
];

export const hasCond = (g: SkillGroup, o: { side: CondSide; ccId: number }) => g.conds.some(c => c.side === o.side && c.ccId === o.ccId);

/** What can be added to a group, one section per side. */
export const pickSections = (g: SkillGroup, options: SkillCondOption[]): PickerSection[] => (['self', 'target'] as const).map(side => ({
    key: side, label: SIDE_LABEL[side],
    items: options.filter(o => o.side === side).map(o => ({
        key: o.side + o.ccId, ccId: o.ccId, name: o.name, icon: o.icon || ccIconUrl('', o.ccId),
        note: fmtCoverage(o.coverage), tip: `${o.name}　覆蓋率 ${fmtCoverage(o.coverage)}`, used: hasCond(g, o),
    })),
}));
