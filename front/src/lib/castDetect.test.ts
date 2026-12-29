import { describe, it, expect } from 'vitest';
import { isCast } from './castDetect';

/** One enable as isCast compares it: DisableAt and SBT. */
const cast = (a: [number, string?], b: [number, string?]) => isCast({ DisableAt: a[0] }, { DisableAt: b[0] }, a[1], b[1]);

describe('isCast', () => {
    it('is a cast when nothing was on before', () => {
        expect(isCast(undefined, { DisableAt: 100 }, undefined, '1')).toBe(true);
    });
    it('is a cast when the server end time moves by 5s', () => {
        expect(cast([100, '63928054695000'], [100, '63928054700000'])).toBe(true);
    });
    it('a sub-second server end-time adjustment is not a cast', () => {
        expect(cast([100, '63928054695000'], [100, '63928054695846'])).toBe(false);
    });
    it('only a param or DisableAt move with the same SBT is not a cast', () => {
        expect(cast([100, '1'], [103, '1'])).toBe(false);
    });
    it('without SBT uses a 1s DisableAt tolerance', () => {
        expect(cast([100], [100.9])).toBe(false);
        expect(cast([100], [101.5])).toBe(true);
    });
});
