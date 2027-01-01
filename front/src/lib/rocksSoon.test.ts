import { describe, expect, it } from 'vitest';
import { createRocksSoon } from './rocksSoon';

const at = (pct: number, id = 'b') => ({ id, pct });

describe('rocks about to land', () => {
    it('warns from 53%, counts down from the rumble, ends as they land', () => {
        const r = createRocksSoon();
        expect(r.step(at(60), false, 0)).toBeNull();
        expect(r.step(at(52.9), false, 1000)).toEqual({ sec: null });
        expect(r.step(at(50), false, 2000)).toEqual({ sec: null });
        r.rumble('b', 2000);
        expect([2000, 3600, 4400, 5000].map(t => r.step(at(50), false, t))).toEqual([{ sec: 3 }, { sec: 1 }, { sec: 1 }, { sec: 0 }]);
        expect(r.step(at(50), true, 5100)).toBeNull();
        expect(r.step(at(50), false, 60_000)).toBeNull();
    });
    it('ignores the rumble that ends a wave, above half life', () => {
        const r = createRocksSoon();
        r.rumble('b', 1000);
        expect(r.step(at(75), false, 1100)).toBeNull();
        expect(r.step(at(53), false, 1200)).toEqual({ sec: null });
    });
    it('stays quiet when first seen at half life, and below it', () => {
        const r = createRocksSoon();
        expect(r.step(at(50), false, 0)).toBeNull();
        expect(r.step(at(40), false, 1)).toBeNull();
    });
    it('gives up 60 s into half life, or 2 s after they should have landed', () => {
        const r = createRocksSoon();
        r.step(at(51), false, 0);
        expect(r.step(at(50), false, 1000)).not.toBeNull();
        expect(r.step(at(50), false, 61_000)).toBeNull();
        r.rumble('b', 70_000);
        expect(r.step(at(50), false, 70_100)).toEqual({ sec: 3 });
        expect(r.step(at(50), false, 74_600)).toBeNull();
    });
    it('starts over when practice fills the life again', () => {
        const r = createRocksSoon();
        r.step(at(50), true, 0);
        r.step(at(100), true, 1);
        expect(r.step(at(50), false, 2)).toEqual({ sec: null });
    });
    it('starts over for the next boss', () => {
        const r = createRocksSoon();
        r.step(at(52), true, 0);
        expect(r.step(at(52, 'c'), false, 1)).toEqual({ sec: null });
    });
});
