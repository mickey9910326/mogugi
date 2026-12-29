import type { EntityCondition, EntityConditionState } from '@/eventActor';

// A full list per change took most of a raid's memory; only every 16th state keeps one.
const FULL_EVERY = 16;
const CACHE_SIZE = 64;

/** Lists rebuilt lately; reads go through a history in order, so the state before is nearly always here. */
const cached: (ConditionState | undefined)[] = new Array(CACHE_SIZE).fill(undefined);
const cachedLists: EntityCondition[][] = new Array(CACHE_SIZE).fill([]);
let next = 0;

function remember(s: ConditionState, list: EntityCondition[]) {
    cached[next] = s;
    cachedLists[next] = list;
    next = (next + 1) % CACHE_SIZE;
}

/** A condition set (an object) or gone (its CCId). */
type Change = EntityCondition | number;

/** The conditions in force from `At` on, stored as what changed since the state before. */
export class ConditionState implements EntityConditionState {
    // Three fields on purpose: a raid holds tens of thousands of these.
    private prev: ConditionState | null = null;
    /** The full list without `prev`; else the changes, a lone one without its array. */
    private data: EntityCondition[] | Change | Change[];

    /** list: sorted by CCId. It is kept, not copied. */
    constructor(public At: number, list: EntityCondition[], prev: ConditionState | null = null) {
        this.data = list;
        if (!prev || prev.depth() + 1 >= FULL_EVERY) return;
        const before = prev.List;
        const changes: Change[] = [];
        let i = 0;
        for (const c of list) {
            while (i < before.length && before[i].CCId < c.CCId) changes.push(before[i++].CCId);
            if (before[i]?.CCId === c.CCId) {
                if (before[i] !== c) changes.push(c);
                i++;
            } else changes.push(c);
        }
        for (; i < before.length; i++) changes.push(before[i].CCId);
        this.prev = prev;
        this.data = changes.length === 1 ? changes[0] : changes;
        remember(this, list);
    }

    get List(): EntityCondition[] {
        if (!this.prev) return this.data as EntityCondition[];
        const hit = cached.indexOf(this);
        if (hit >= 0) return cachedLists[hit];
        const by = new Map(this.prev.List.map(c => [c.CCId, c]));
        for (const c of Array.isArray(this.data) ? this.data as Change[] : [this.data]) {
            if (typeof c === 'number') by.delete(c); else by.set(c.CCId, c);
        }
        const list = [...by.values()].sort((a, b) => a.CCId - b.CCId);
        remember(this, list);
        return list;
    }

    /** What changed since `before`; null when this state is not stored as changes to it. */
    changesSince(before: EntityConditionState): readonly Change[] | null {
        if (this.prev !== before) return null;
        return Array.isArray(this.data) ? this.data as Change[] : [this.data];
    }

    /** The same conditions from another time on, without holding on to earlier states. */
    from(at: number): ConditionState {
        return new ConditionState(at, this.List);
    }

    private depth(): number {
        let n = 0;
        for (let s = this.prev; s; s = s.prev) n++;
        return n;
    }
}
