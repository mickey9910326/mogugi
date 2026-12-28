import { describe, it, expect, vi, afterEach } from 'vitest';
import { db } from '@/store';
import { loadNameMaps, loadOverlayNames } from './gameData';

describe('loadNameMaps', () => {
    afterEach(() => vi.restoreAllMocks());

    it('resolves false when the db opens but a required query throws', async () => {
        vi.spyOn(db.value, 'tryOpen').mockResolvedValue();
        vi.spyOn(db.value, 'getSortedListData').mockRejectedValue(new Error('malformed'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(loadNameMaps()).resolves.toBe(false);
    });
});

describe('loadOverlayNames', () => {
    afterEach(() => vi.restoreAllMocks());

    it('reads only the lists the overlay shows', async () => {
        vi.spyOn(db.value, 'tryOpen').mockResolvedValue();
        const lists = vi.spyOn(db.value, 'getSortedListData').mockResolvedValue([{ Id: 5, Name: 'n' }]);
        const enchants = vi.spyOn(db.value, 'getOptionSets').mockResolvedValue([]);
        await expect(loadOverlayNames()).resolves.toBe(true);
        expect(lists.mock.calls.map(c => c[0]).sort()).toEqual(['CharCondList', 'RaceList', 'SkillList']);
        expect(enchants).not.toHaveBeenCalled();
    });

    it('resolves false when the db cannot be opened', async () => {
        vi.spyOn(db.value, 'tryOpen').mockRejectedValue(new Error('404'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(loadOverlayNames()).resolves.toBe(false);
    });
});
