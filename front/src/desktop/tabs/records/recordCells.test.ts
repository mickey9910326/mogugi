import { describe, it, expect } from 'vitest';
import { dateView, pageItems, typedDate } from './recordCells';

describe('pageItems', () => {
    it('keeps at most seven slots with the first and last page', () => {
        expect(pageItems(1, 3)).toEqual([1, 2, 3]);
        expect(pageItems(1, 20)).toEqual([1, 2, 3, 4, 5, 0, 20]);
        expect(pageItems(10, 20)).toEqual([1, 0, 9, 10, 11, 0, 20]);
        expect(pageItems(20, 20)).toEqual([1, 0, 16, 17, 18, 19, 20]);
    });
});

describe('typed dates', () => {
    it('fills the clock and rejects what is no date', () => {
        expect(typedDate(' 2026/3/5 ', '23:59')).toBe('2026-03-05T23:59');
        expect(typedDate('2026-03-05 8:07', '00:00')).toBe('2026-03-05T08:07');
        expect(typedDate('', '00:00')).toBe('');
        expect(typedDate('2026-02-30', '00:00')).toBeNull();
        expect(typedDate('abc', '00:00')).toBeNull();
    });
    it('shows the time only when it is not the default one', () => {
        expect(dateView('2026-03-05T00:00', '00:00')).toEqual({ text: '2026-03-05', year: 2026, month: 3, day: 5 });
        expect(dateView('2026-03-05T08:07', '00:00').text).toBe('2026-03-05 08:07');
    });
});
