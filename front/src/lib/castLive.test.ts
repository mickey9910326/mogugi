import { describe, expect, it } from 'vitest';
import type { eventBardsongPulse, eventCastStart } from '@/protocols';
import type { EntityActor } from '@/eventActor';
import { awakeningGiven, castingNow } from './castLive';

const start = (Id: string, SkillId: number, Ms: number, Stop = false): eventCastStart =>
    ({ EventId: 47, At: Math.floor(Ms / 1000), Id, SkillId, Ms, Stop });
const pulse = (Id: string, At: number, Stop = false): eventBardsongPulse =>
    ({ EventId: 25, At, Id, Targets: Stop ? [] : [Id], Stop });
const at = (casts: eventCastStart[], now: number, pulses: eventBardsongPulse[] = [], party: string[] = []) =>
    castingNow(casts, pulses, { ownerId: 'me', party, now });

describe('a score being played', () => {
    const casts = [start('me', 10003, 100_500)];
    const sec = (now: number, pulses: eventBardsongPulse[] = [], more: eventCastStart[] = []) => at([...casts, ...more], now, pulses).songs[0]?.sec;
    it('counts whole seconds to the first beat, never below 1, and gives up without one', () => {
        expect([100_500, 101_000, 111_000, 112_000].map(t => sec(t))).toEqual([11, 10, 1, undefined]);
    });
    it('starts again at every beat until the stop; a pulse of the song before or of another is none', () => {
        const beats = [110, 120, 131, 141, 151].map(s => pulse('me', s));
        const songs = (now: number, n: number) => at(casts, now, beats.slice(0, n)).songs;
        expect(songs(110_900, 1)).toEqual([{ id: 'me', sec: 10, on: true }]);
        expect(songs(120_500, 1)).toEqual([{ id: 'me', sec: 1, on: true }]);
        expect(songs(121_000, 2)[0].sec).toBe(11);
        expect(songs(152_000, 5)[0].sec).toBe(10);
        expect(songs(110_900, 0)).toEqual([{ id: 'me', sec: 1, on: false }]);
        expect(sec(103_000, [pulse('me', 90), pulse('me', 101)])).toBe(8);
        expect(sec(111_000, [pulse('p2', 110)])).toBe(1);
        expect(sec(125_000, [pulse('me', 110)])).toBeUndefined();
    });
    it('counts the next song at once after the stop of the last', () => {
        const more = [start('me', 10003, 160_400, true), start('me', 10003, 160_520)];
        expect(at([...casts, ...more], 161_000, [pulse('me', 151)]).songs).toEqual([{ id: 'me', sec: 10, on: false }]);
    });
    it('shows a song already under way when it comes into view', () => {
        expect(at([{ ...start('me', 10003, 100_500), At: 125 }], 125_500).songs).toEqual([{ id: 'me', sec: 6, on: true }]);
    });
    it('ends with its stop, even within a second, until the next start', () => {
        expect(sec(101_000, [], [start('me', 10003, 100_900, true)])).toBeUndefined();
        expect(sec(102_000, [], [start('me', 10003, 100_900, true), start('me', 10003, 101_000)])).toBe(10);
    });
    it('shows the party too, soonest first, and nobody else', () => {
        const all = [...casts, start('x', 10003, 99_000), start('p2', 10003, 99_500)];
        expect(at(all, 102_000, [], ['p2']).songs).toMatchObject([{ id: 'p2', sec: 8 }, { id: 'me', sec: 9 }]);
        expect(at(all, 102_000).songs.map(s => s.id)).toEqual(['me']);
    });
});

describe('覺醒 for the caster of 力量團聚', () => {
    const actor = (At: number, DisableAt: number) => ({ conditionMap: { 516: { CCId: 516, At, DisableAt } } }) as unknown as EntityActor;
    const o = { ownerId: 'me', party: ['me', 'p1', 'p2'], now: 103 };
    const mine = [start('me', 58014, 100_200)];
    it('is what the party got from it', () => {
        expect(awakeningGiven(mine, { p1: actor(101, 111), p2: actor(101, 112), x: actor(101, 150) }, o)?.DisableAt).toBe(112);
    });
    it('is none for the cast of another, an older one or a cancelled one', () => {
        expect(awakeningGiven([start('p1', 58014, 100_200)], { p2: actor(101, 111) }, o)).toBeNull();
        expect(awakeningGiven(mine, { p1: actor(95, 105) }, o)).toBeNull();
        expect(awakeningGiven(mine, {}, o)).toBeNull();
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
