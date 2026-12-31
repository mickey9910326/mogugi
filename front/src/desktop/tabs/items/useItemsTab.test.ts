import { describe, expect, it } from 'vitest';
import { cycleSort } from './useItemsTab';

describe('cycleSort', () => {
    it('cycles one key asc, desc, off and replaces other keys on a plain click', () => {
        expect(cycleSort([], 'qty', false)).toEqual([{ key: 'qty', order: 'asc' }]);
        expect(cycleSort([{ key: 'qty', order: 'asc' }, { key: 'item', order: 'asc' }], 'qty', false)).toEqual([{ key: 'qty', order: 'desc' }]);
        expect(cycleSort([{ key: 'qty', order: 'desc' }], 'qty', false)).toEqual([]);
    });
    it('keeps a stacked key in its place with Shift', () => {
        const two = cycleSort(cycleSort([], 'entity', false), 'qty', true);
        expect(two.map(s => s.key)).toEqual(['entity', 'qty']);
        expect(cycleSort(two, 'entity', true)).toEqual([{ key: 'entity', order: 'desc' }, { key: 'qty', order: 'asc' }]);
    });
});
