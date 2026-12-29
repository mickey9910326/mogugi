import type { EntityCondition, EntityConditionState } from '@/eventActor';
import { ConditionState } from './conditionState';

/** One CC through a history: from state `at[k]` on it is `cond[k]`, or off when undefined. */
interface Track { at: number[]; cond: (EntityCondition | undefined)[] }

/** From state `i` (at `At`) on, `cond` is the asked CC in force; undefined when none is. */
export interface Step { i: number; At: number; cond: EntityCondition | undefined }

class HistoryIndex {
    readonly tracks = new Map<number, Track>();
    private held = new Map<number, EntityCondition>();
    private size = 0;
    private last: EntityConditionState | undefined;

    /** False when states already read were dropped, which a new index has to redo. */
    follow(history: readonly EntityConditionState[]): boolean {
        if (this.size && history[this.size - 1] !== this.last) return false;
        for (; this.size < history.length; this.size++) {
            const st = history[this.size];
            const changes = this.last && st instanceof ConditionState ? st.changesSince(this.last) : null;
            if (changes) for (const c of changes) this.set(typeof c === 'number' ? c : c.CCId, typeof c === 'number' ? undefined : c);
            else {
                const list = st.List;
                const now = new Set(list.map(c => c.CCId));
                for (const id of [...this.held.keys()]) if (!now.has(id)) this.set(id, undefined);
                for (const c of list) if (this.held.get(c.CCId) !== c) this.set(c.CCId, c);
            }
            this.last = st;
        }
        return true;
    }

    private set(id: number, cond: EntityCondition | undefined) {
        if (cond) this.held.set(id, cond); else this.held.delete(id);
        let t = this.tracks.get(id);
        if (!t) this.tracks.set(id, t = { at: [], cond: [] });
        t.at.push(this.size);
        t.cond.push(cond);
    }
}

// Histories only grow, so each new state is read once however often the numbers are worked out.
const known = new WeakMap<object, HistoryIndex>();

function indexOf(history: readonly EntityConditionState[]): HistoryIndex {
    let x = known.get(history);
    if (!x?.follow(history)) {
        x = new HistoryIndex();
        x.follow(history);
        known.set(history, x);
    }
    return x;
}

/** Every CC that is ever on in the history. */
export function idsIn(history: readonly EntityConditionState[]): Iterable<number> {
    return indexOf(history).tracks.keys();
}

/**
 * The states where one of the CCs changes, and the first state. With several in force
 * the one with the lowest id is given, which a sorted list has first.
 */
export function stepsOf(history: readonly EntityConditionState[], ccIds: readonly number[]): Step[] {
    if (history.length === 0) return [];
    const x = indexOf(history);
    const tracks = [...ccIds].sort((a, b) => a - b).map(id => x.tracks.get(id)).filter(t => t !== undefined);
    const out: Step[] = [];
    const next = tracks.map(() => 0);
    for (let i = 0; i < history.length;) {
        let cond: EntityCondition | undefined, after = history.length;
        tracks.forEach((t, k) => {
            if (t.at[next[k]] === i) next[k]++;
            if (next[k] > 0) cond ??= t.cond[next[k] - 1];
            if (next[k] < t.at.length) after = Math.min(after, t.at[next[k]]);
        });
        out.push({ i, At: history[i].At, cond });
        i = after;
    }
    return out;
}

/** Last position in the sorted list that is <= v, or -1. */
function lastLe(list: readonly number[], v: number): number {
    let lo = 0, hi = list.length - 1, at = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] <= v) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return at;
}

/** The state in force at a time, or -1 before the first one. */
export function lastIdxAt(history: readonly EntityConditionState[], at: number): number {
    let lo = 0, hi = history.length - 1, idx = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (history[mid].At <= at) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return idx;
}

/**
 * Per CC, what is in force in state `from` and each change up to state `to`. The states'
 * lists are not read: they are stored as changes and costly to put together.
 */
export function* changesOf(history: readonly EntityConditionState[], from: number, to: number): Generator<[ccId: number, Step[]]> {
    for (const [id, t] of indexOf(history).tracks) {
        const steps: Step[] = [];
        for (let k = Math.max(0, lastLe(t.at, from)); k < t.at.length && t.at[k] <= to; k++) {
            const i = Math.max(from, t.at[k]);
            steps.push({ i, At: history[i].At, cond: t.cond[k] });
        }
        if (steps.some(s => s.cond)) yield [id, steps];
    }
}

/** Whether one of the CCs is in force in state `i`. */
export function onAtState(history: readonly EntityConditionState[], ccIds: readonly number[], i: number): boolean {
    const x = indexOf(history);
    return ccIds.some(id => {
        const t = x.tracks.get(id);
        const k = t ? lastLe(t.at, i) : -1;
        return k >= 0 && t!.cond[k] !== undefined;
    });
}

/** Every CC in force in one of the states from..to. */
export function idsBetween(history: readonly EntityConditionState[], from: number, to: number): number[] {
    const out: number[] = [];
    if (to < from) return out;
    for (const [id, t] of indexOf(history).tracks) {
        const k = Math.max(0, lastLe(t.at, from));
        for (let j = k; j < t.at.length && t.at[j] <= to; j++) {
            if (t.cond[j]) { out.push(id); break; }
        }
    }
    return out;
}
