import type { EntityConditionState } from '@/eventActor';
import { changesOf, lastIdxAt, type Step } from './conditionIndex';
import { CC_MERGE_MAP } from './effectTimeline';
import { paramNumber } from './ccParamSpecs';

export interface CcValueSummary {
    /** Per key: the reading with the largest amount (|n|); non-numeric keys keep the latest. */
    values: Record<string, string>;
    coveragePct: number;
}

/** Coverage as shown in the battle tab; 100% drops the decimal so cells keep one width. */
export function fmtCoveragePct(pct: number): string {
    const s = pct.toFixed(1);
    return (s === '100.0' ? '100' : s) + '%';
}

const amount = (raw: string | undefined) => {
    const n = paramNumber(raw);
    return n === null ? null : Math.abs(n);
};

/** Every CC on the entity within [start, end], aliases folded into the canonical id. */
export function ccValueSummaries(history: EntityConditionState[], start: number, end: number): Map<number, CcValueSummary> {
    const out = new Map<number, CcValueSummary>();
    if (end <= start || history.length === 0) return out;
    const steps = new Map<number, (Step & { ccId: number })[]>();
    for (const [ccId, list] of changesOf(history, Math.max(0, lastIdxAt(history, start)), lastIdxAt(history, end))) {
        const id = CC_MERGE_MAP[ccId] ?? ccId;
        steps.set(id, [...steps.get(id) ?? [], ...list.map(s => ({ ...s, At: Math.max(start, s.At), ccId }))]);
    }
    for (const [id, list] of steps) {
        list.sort((a, b) => a.i - b.i || a.ccId - b.ccId);
        const values: Record<string, string> = {};
        const on = new Set<number>();
        let onSec = 0;
        list.forEach((s, k) => {
            if (s.cond) { on.add(s.ccId); absorb(values, s.cond.Params ?? {}); } else on.delete(s.ccId);
            if (on.size) onSec += (list[k + 1]?.At ?? end) - s.At;
        });
        out.set(id, { values, coveragePct: 100 * onSec / (end - start) });
    }
    return out;
}

function absorb(values: Record<string, string>, p: Record<string, string>) {
    for (const k in p) {
        const n = amount(p[k]);
        const prev = values[k] === undefined ? undefined : amount(values[k]);
        // Numbers beat text; among text the latest wins.
        const take = prev === undefined || (n === null ? prev === null : prev === null || n > prev);
        if (take) values[k] = p[k];
    }
}
