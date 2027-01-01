import type { AlertCond, AlertKind, AlertRule, AlertTarget } from '@/lib/overlaySettings';
import type { Token } from '@/lib/sentence';
import { DEFAULT_CC_ID } from './ruleSummary';

export const KINDS: { value: AlertKind; label: string }[] = [
    { value: 'countdown', label: '倒數提醒' },
    { value: 'appear', label: '出現時' },
    { value: 'periodic', label: '定時檢查' },
];
export const TARGETS: { value: AlertTarget; label: string }[] = [
    { value: 'boss', label: 'BOSS' },
    { value: 'self', label: '自身' },
    { value: 'all', label: '全隊（包含自身）' },
    { value: 'party', label: '其他隊友' },
];
export const COND_MODES = [
    { value: 'present', label: '有' },
    { value: 'absent', label: '沒有' },
] as const;
export const JOINS = [
    { value: 'and', label: '全部成立（且）' },
    { value: 'or', label: '任一成立（或）' },
] as const;

export function kindPatch(rule: AlertRule, kind: AlertKind): Partial<AlertRule> {
    if (kind === 'periodic') return { kind, ccId: 0, times: [] };
    if (kind === 'appear') return { kind, ccId: rule.ccId || DEFAULT_CC_ID, times: [] };
    return { kind, ccId: rule.ccId || DEFAULT_CC_ID, times: rule.times.length ? rule.times : [10] };
}

// The new row holds as it is, so adding one does not silence the rule: the watched CC is on.
export const addedCond = (rule: AlertRule): AlertCond[] => [...rule.conds,
    rule.kind === 'periodic' ? { mode: 'absent', ccId: DEFAULT_CC_ID } : { mode: 'present', ccId: rule.ccId }];
export const editedCond = (rule: AlertRule, i: number, p: Partial<AlertCond>): AlertCond[] =>
    rule.conds.map((c, j) => j === i ? { ...c, ...p } : c);
export const removedCond = (rule: AlertRule, i: number): AlertCond[] => rule.conds.filter((_, j) => j !== i);

export const ruleTokens = (rule: AlertRule): Token[] =>
    (rule.kind === 'countdown' ? ['名字', 'CC', '秒'] : rule.kind !== 'periodic' ? ['名字', 'CC'] : ['名字']);
export const placeholders = (rule: AlertRule) => ruleTokens(rule).map(t => `{${t}}`).join('、');
export const defaultSentence = (rule: AlertRule) =>
    rule.kind === 'countdown' ? '{名字} {CC} 剩 {秒} 秒' : rule.kind !== 'periodic' ? '{名字} {CC}' : '{名字} 條件成立';
