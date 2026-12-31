import { describe, it, expect } from 'vitest';
import { dateView, detailLines, pageItems, typedDate } from './recordCells';
import type { BattleRow } from '@/lib/battleFilter';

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

describe('detailLines', () => {
    const pl = (EntityId: string, Name: string, Dps: number) => ({ EntityId, Name, Arcana: 0, Damage: Dps, Dps });
    const row = (extra: Partial<BattleRow>) => ({ key: 'k', file: 'f', code: 'c', tier: '', player: 'a', startedAtLocal: '', sizeBytes: 1, sortTime: 1, ...extra }) as BattleRow;
    const brief = (r: BattleRow) => detailLines(r).lines.map(l => [
        l.name, l.party.map(i => `${i.ItemClass}x${i.Count}`).join(' '), l.unseen ? 'unseen' : l.own.map(i => `${i.ItemClass}x${i.Count}`).join(' '),
    ]);

    it('gives each player the party items won and the own chest, equal ones as one', () => {
        const it = (ItemClass: number, Count: number, Winner: string) => ({ ItemClass, Count, Winner });
        const r = row({
            players: [pl('2', 'b', 5), pl('1', 'a', 9), pl('3', 'c', 1)], partySize: 3,
            rewards: {
                PartyChest: { Members: ['1', '2'], Items: [it(7, 1, 'a'), it(8, 2, 'a'), it(7, 1, 'a'), it(7, 1, 'b')] },
                Chests: [{ Owner: '1', OwnerName: 'a', Items: [{ ItemClass: 5, Count: 1 }] }, { Owner: '1', OwnerName: 'a', Items: [{ ItemClass: 5, Count: 1 }] }],
            },
        });
        // c was not in the party, so no chest is missed.
        expect(brief(r)).toEqual([['a', '7x2 8x2', '5x2'], ['b', '7x1', 'unseen'], ['c', '', '']]);
        expect(detailLines(r).ownTitle).toBe('個人寶箱 · 1 / 3');
        // The record itself stays as it was.
        expect(r.rewards!.PartyChest!.Items[0].Count).toBe(1);
    });
    it('keeps other enchants apart and items of nobody known', () => {
        const scroll = (Enchant: number) => ({ ItemClass: 62059, Count: 1, Enchant });
        const r = row({
            players: [pl('1', 'a', 9)],
            rewards: {
                PartyChest: { Members: ['1'], Items: [{ ItemClass: 7, Count: 1, Winner: '' }, { ItemClass: 7, Count: 1, Winner: 'z' }] },
                Chests: [{ Owner: '1', OwnerName: 'a', Items: [scroll(1), scroll(2)] }, { Owner: '9', OwnerName: 'z', Items: [{ ItemClass: 5, Count: 1 }] }],
            },
        });
        expect(brief(r)).toEqual([['a', '', '62059x1 62059x1'], ['z', '7x1', '5x1'], ['得主不明', '7x1', '']]);
    });
    it('misses no chest in a record without rewards', () => {
        expect(brief(row({ players: [pl('1', 'a', 9)] }))).toEqual([['a', '', '']]);
    });
});
