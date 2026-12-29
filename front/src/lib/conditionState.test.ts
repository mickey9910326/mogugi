import { describe, it, expect } from 'vitest';
import type { EntityCondition } from '@/eventActor';
import { ConditionState } from './conditionState';

const cc = (CCId: number, At = 0): EntityCondition => ({ Id: 'x', At, CCId, DisableAt: 0, AttackerId: '', Params: {} });

describe('ConditionState', () => {
    it('gives back exactly the lists it was built from, in any reading order', () => {
        const map = new Map<number, EntityCondition>();
        const lists: EntityCondition[][] = [], states: ConditionState[] = [];
        let seed = 7;
        const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
        for (let t = 0; t < 1000; t++) {
            for (let k = 0; k <= rnd(3); k++) {
                const id = rnd(40);
                if (rnd(3) === 0) map.delete(id); else map.set(id, cc(id, t));
            }
            const list = [...map.values()].sort((a, b) => a.CCId - b.CCId);
            lists.push(list);
            states.push(new ConditionState(t, list, states.at(-1) ?? null));
        }
        for (let i = 0; i < 3000; i++) {
            const k = i < 1000 ? i : rnd(1000);
            const got = states[k].List;
            expect(got.length).toBe(lists[k].length);
            expect(got.every((c, j) => c === lists[k][j])).toBe(true);
        }
    });

    it('from() restamps without the earlier states', () => {
        const a = new ConditionState(1, [cc(1)]);
        const b = new ConditionState(2, [cc(1), cc(2)], a).from(9);
        expect(b.At).toBe(9);
        expect(b.List.map(c => c.CCId)).toEqual([1, 2]);
    });
});
