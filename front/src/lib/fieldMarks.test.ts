import { describe, expect, it } from 'vitest';
import type { eventFieldMark } from '@/protocols';
import { createFieldMarks, type OrbLife } from './fieldMarks';

const mark = (Id: string, Clock: number, State: eventFieldMark['State'], At = 100, Kind: 'rock' | 'orb' = 'rock'): eventFieldMark =>
    ({ EventId: 48, At, Id, Kind, Clock, State });
const none = () => undefined;

describe('rocks', () => {
    it('follows each rock until it is gone', () => {
        const f = createFieldMarks();
        [mark('a', 3, 'on'), mark('b', 6, 'on'), mark('a', 3, 'lit')].forEach(f.apply);
        expect(f.view(101, none).rocks).toEqual([{ clock: 3, state: 'lit' }, { clock: 6, state: 'on' }]);
        [mark('a', 3, 'on'), mark('b', 6, 'gone')].forEach(f.apply);
        expect(f.view(102, none).rocks).toEqual([{ clock: 3, state: 'on' }]);
    });
    it('a new landing takes the clock; each drops 90 s after landing', () => {
        const f = createFieldMarks();
        [mark('a', 3, 'on'), mark('c', 3, 'on', 150), mark('c', 3, 'lit', 200)].forEach(f.apply);
        expect(f.view(201, none).rocks).toEqual([{ clock: 3, state: 'lit' }]);
        expect(f.view(240, none).rocks).toEqual([]);
    });
    it('reset drops everything, and an empty view is one object', () => {
        const f = createFieldMarks();
        const empty = f.view(1, none);
        f.apply(mark('a', 3, 'on'));
        f.reset();
        expect(f.view(101, none)).toBe(empty);
    });
});

describe('orbs', () => {
    const orbs = () => {
        const f = createFieldMarks();
        [['x', 3], ['y', 7], ['z', 11]].forEach(([id, c]) => f.apply(mark(id as string, c as number, 'on', 100, 'orb')));
        return f;
    };
    const lives: Record<string, OrbLife> = { x: { life: 82, max: 100 }, y: { life: 10 } };
    it('shows the life where known, else the clock alone', () => {
        expect(orbs().view(101, id => lives[id]).orbs).toEqual([
            { clock: 3, life: 82, max: 100 }, { clock: 7, life: 10, max: null }, { clock: 11, life: null, max: null },
        ]);
    });
    it('drops a dead one, and one whose entity was dropped, for good', () => {
        const f = orbs();
        f.view(101, id => lives[id]);
        expect(f.view(102, id => (id === 'x' ? null : id === 'y' ? undefined : lives[id])).orbs.map(o => o.clock)).toEqual([11]);
        expect(f.view(105, id => lives[id]).orbs.map(o => o.clock)).toEqual([11]);
    });
    it('gives up on one whose entity never turns up', () => {
        const f = orbs();
        expect(f.view(109, () => undefined).orbs).toHaveLength(3);
        expect(f.view(110, () => undefined).orbs).toEqual([]);
    });
});
