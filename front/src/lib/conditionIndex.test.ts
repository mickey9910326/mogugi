import { describe, it, expect } from 'vitest';
import type { EntityCondition, EntityConditionState } from '@/eventActor';
import { idsBetween, idsIn, onAtState, stepsOf } from './conditionIndex';
import { ConditionState } from './conditionState';

const cc = (CCId: number, At = 0): EntityCondition => ({ At, CCId, DisableAt: 0, AttackerId: '', Params: {} });

/** A growing history as an actor builds it, with the same lists written out in full. */
function random(states: number) {
    const map = new Map<number, EntityCondition>();
    const history: ConditionState[] = [], plain: EntityConditionState[] = [];
    let seed = 11;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let t = 0; t < states; t++) {
        for (let k = 0; k <= rnd(3); k++) {
            const id = rnd(12);
            if (rnd(3) === 0) map.delete(id); else map.set(id, cc(id, t));
        }
        const list = [...map.values()].sort((a, b) => a.CCId - b.CCId);
        history.push(new ConditionState(t, list, history.at(-1) ?? null));
        plain.push({ At: t, List: list });
    }
    return { history, plain };
}

/** What stepsOf gives, worked out state by state. */
function slowSteps(plain: EntityConditionState[], ids: number[]) {
    return plain.map((s, i) => ({ i, At: s.At, cond: s.List.find(c => ids.includes(c.CCId)) }));
}

describe('conditionIndex', () => {
    it('gives the condition every full list has, while the history grows', () => {
        const { history, plain } = random(300);
        const grown: ConditionState[] = [];
        for (const [n, s] of history.entries()) {
            grown.push(s);
            if (n % 37 && n < 299) continue;
            for (const ids of [[3], [7, 2], [50]]) {
                const steps = stepsOf(grown, ids);
                for (const want of slowSteps(plain.slice(0, n + 1), ids)) {
                    expect(steps.findLast(x => x.i <= want.i)?.cond).toBe(want.cond);
                }
                expect(stepsOf(plain.slice(0, n + 1), ids)).toEqual(steps);
            }
        }
    });

    it('starts over when the oldest states were dropped', () => {
        const { history, plain } = random(60);
        stepsOf(history, [1]);
        history.splice(0, 20, history[19].from(19));
        const want = plain.slice(19);
        for (const { i, cond } of slowSteps(want, [1])) expect(stepsOf(history, [1]).findLast(x => x.i <= i)?.cond).toBe(cond);
    });

    it('answers which conditions are on', () => {
        const { history, plain } = random(120);
        expect([...idsIn(history)].sort()).toEqual([...new Set(plain.flatMap(s => s.List.map(c => c.CCId)))].sort());
        for (const [a, b] of [[0, 119], [5, 5], [40, 47], [119, 119]]) {
            expect(idsBetween(history, a, b).sort()).toEqual([...new Set(plain.slice(a, b + 1).flatMap(s => s.List.map(c => c.CCId)))].sort());
        }
        for (let i = 0; i < 120; i++) expect(onAtState(history, [4, 9], i)).toBe(plain[i].List.some(c => c.CCId === 4 || c.CCId === 9));
        expect(idsBetween(history, 5, 4)).toEqual([]);
        expect(stepsOf([], [1])).toEqual([]);
    });
});
