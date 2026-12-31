import { describe, expect, it } from 'vitest';
import type { eventBardsongPulse, eventCastStart } from '@/protocols';
import { castingNow } from './castLive';

const start = (Id: string, SkillId: number, Ms: number, Stop = false): eventCastStart =>
    ({ EventId: 47, At: Math.floor(Ms / 1000), Id, SkillId, Ms, Stop });
const pulse = (Id: string, At: number, Stop = false): eventBardsongPulse =>
    ({ EventId: 25, At, Id, Targets: Stop ? [] : [Id], Stop });
const at = (casts: eventCastStart[], now: number, pulses: eventBardsongPulse[] = [], party: string[] = []) =>
    castingNow(casts, pulses, { ownerId: 'me', party, now });

describe('戰吼 being started', () => {
    const casts = [start('me', 10003, 100_500)];
    it('counts whole seconds to the first pulse, never below 1', () => {
        expect(at(casts, 100_500).warcry).toBe(11);
        expect(at(casts, 101_000).warcry).toBe(10);
        expect(at(casts, 111_000).warcry).toBe(1);
        expect(at(casts, 112_000).warcry).toBeNull();
    });
    it('ends at the first pulse, or a stop after it', () => {
        expect(at(casts, 111_000, [pulse('me', 110)]).warcry).toBeNull();
        expect(at(casts, 103_000, [pulse('me', 102, true)]).warcry).toBeNull();
        // The previous song's stop, in the same second as the new start.
        expect(at(casts, 103_000, [pulse('me', 100, true), pulse('me', 90)]).warcry).toBe(8);
        expect(at(casts, 103_000, [pulse('p2', 102)]).warcry).toBe(8);
    });
    it('is the owner\'s only', () => {
        expect(at([start('p2', 10003, 100_000)], 101_000).warcry).toBeNull();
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
