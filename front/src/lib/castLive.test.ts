import { describe, expect, it } from 'vitest';
import type { eventBardsongPulse, eventCastStart } from '@/protocols';
import { castingNow } from './castLive';

const start = (Id: string, SkillId: number, Ms: number, Stop = false): eventCastStart =>
    ({ EventId: 47, At: Math.floor(Ms / 1000), Id, SkillId, Ms, Stop });
const pulse = (Id: string, At: number, Stop = false): eventBardsongPulse =>
    ({ EventId: 25, At, Id, Targets: Stop ? [] : [Id], Stop });
const at = (casts: eventCastStart[], now: number, pulses: eventBardsongPulse[] = [], party: string[] = []) =>
    castingNow(casts, pulses, { ownerId: 'me', party, now });

describe('a score being played', () => {
    const casts = [start('me', 10003, 100_500)];
    const sec = (now: number, pulses: eventBardsongPulse[] = [], more: eventCastStart[] = []) => at([...casts, ...more], now, pulses).songs[0]?.sec;
    it('counts whole seconds to the first pulse, never below 1', () => {
        expect([100_500, 101_000, 111_000, 112_000].map(t => sec(t))).toEqual([11, 10, 1, undefined]);
    });
    it('ends at the first pulse, not at one of the song before', () => {
        expect(sec(111_000, [pulse('me', 110)])).toBeUndefined();
        expect(sec(103_000, [pulse('me', 90), pulse('me', 101)])).toBe(8);
        expect(sec(111_000, [pulse('p2', 110)])).toBe(1);
    });
    it('ends with its stop, even within a second, until the next start', () => {
        expect(sec(101_000, [], [start('me', 10003, 100_900, true)])).toBeUndefined();
        expect(sec(102_000, [], [start('me', 10003, 100_900, true), start('me', 10003, 101_000)])).toBe(10);
    });
    it('shows the party too, soonest first, and nobody else', () => {
        const all = [...casts, start('x', 10003, 99_000), start('p2', 10003, 99_500)];
        expect(at(all, 102_000, [], ['p2']).songs).toEqual([{ id: 'p2', sec: 8 }, { id: 'me', sec: 9 }]);
        expect(at(all, 102_000).songs.map(s => s.id)).toEqual(['me']);
    });
});

describe('崩壞的波動 being cast', () => {
    it('lasts until the stop, at most 2.2 s', () => {
        const casts = [start('p2', 59005, 100_000)];
        expect(at(casts, 101_000).wave).toBe(true);
        expect(at(casts, 102_200).wave).toBe(false);
        expect(at([...casts, start('p2', 59005, 101_500, true)], 101_600).wave).toBe(false);
    });
    it('one caster stopping leaves another casting', () => {
        const casts = [start('a', 59005, 100_000), start('b', 59005, 100_200), start('a', 59005, 101_000, true)];
        expect(at(casts, 101_100).wave).toBe(true);
    });
    it('counts the party and the owner; anyone without a roster', () => {
        expect(at([start('x', 59005, 100_000)], 101_000, [], ['me', 'p2']).wave).toBe(false);
        expect(at([start('me', 59005, 100_000)], 101_000, [], ['p2']).wave).toBe(true);
        expect(at([start('x', 59005, 100_000)], 101_000).wave).toBe(true);
    });
});
