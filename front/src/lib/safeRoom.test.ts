import { describe, expect, it } from 'vitest';
import { createSafeRoom, type SafeRoomActor } from './safeRoom';

const boss = (at = 100, o: Partial<SafeRoomActor> = {}): SafeRoomActor => ({ id: 'b', raceId: 7615, appearAt: at, maxLife: 100, life: 100, alive: true, ...o });
const room = (id: string, at: number): SafeRoomActor => ({ id, raceId: 7622, appearAt: at, alive: true });
const left = (t: ReturnType<typeof createSafeRoom>, actors: SafeRoomActor[], now: number) => t.step(actors, now, 10)?.remaining;

describe('safe room', () => {
    it('predicts the first one, ignores the opening nine, then every 62.7 s', () => {
        const t = createSafeRoom();
        const b = boss();
        expect(left(t, [b], 100)).toBeCloseTo(8.4);
        const nine = [room('r1', 103), room('r2', 103)];
        expect(left(t, [b, ...nine], 104)).toBeCloseTo(4.4);
        expect(left(t, [b, ...nine, room('s1', 108)], 108)).toBeCloseTo(62.7);
    });
    it('times the first one from the moment the boss is seen, not from its whole second', () => {
        const t = createSafeRoom();
        expect(left(t, [boss()], 100.8)).toBeCloseTo(8.4);
        expect(left(t, [boss()], 102)).toBeCloseTo(7.2);
    });
    it('goes by the pick, before and after the room comes', () => {
        const t = createSafeRoom();
        left(t, [boss()], 100.5);
        t.pick('p', 107.2);
        expect(left(t, [boss()], 107.3)).toBeCloseTo(1.5);
        const s1 = room('s1', 108);
        expect(left(t, [boss(), s1], 109)).toBeCloseTo(107.2 + 1.6 + 62.7 - 109);
    });
    it('rolls on when a predicted one passed unseen', () => {
        const t = createSafeRoom();
        left(t, [boss()], 100);
        expect(left(t, [boss()], 111)).toBeCloseTo(-2.6);
        expect(left(t, [boss()], 112)).toBeCloseTo(108.4 + 62.7 - 112);
    });
    it.each([
        ['an appearance already there', [boss(), room('r1', 100)]],
        ['life below max', [boss(100, { life: 50 })]],
    ])('attached mid-fight (%s): nothing until a real one', (_n, actors) => {
        const t = createSafeRoom();
        expect(t.step(actors, 101, 10)).toBeNull();
        expect(left(t, [...actors, room('s1', 103)], 103)).toBeCloseTo(62.7);
    });
    it('uses the newest boss, and only while it lives', () => {
        const t = createSafeRoom();
        expect(t.step([], 100, 10)).toBeNull();
        expect(t.step([boss(100, { alive: false })], 100, 10)).toBeNull();
        left(t, [boss()], 100);
        expect(left(t, [boss(), boss(200, { id: 'b2' })], 200)).toBeCloseTo(8.4);
    });
    it('tells the picked player until the room is gone', () => {
        const t = createSafeRoom();
        const at = (actors: SafeRoomActor[], now: number) => { t.step(actors, now, 10); return t.target(actors, now); };
        const old = room('r1', 103);
        expect(at([boss(), old], 106)).toBeNull();
        t.pick('p', 106.8);
        expect(at([boss(), { ...old, alive: false }], 107)).toBe('p');
        expect(at([boss(), old, room('s1', 108)], 110)).toBe('p');
        expect(at([boss(), old, { ...room('s1', 108), alive: false }], 115)).toBeNull();
        t.pick('q', 169.5);
        expect(at([boss()], 189)).toBe('q');
        expect(at([boss()], 190)).toBeNull();
    });
    it('a pick tells the time after joining midway, without speaking', () => {
        const t = createSafeRoom();
        const b = boss(100, { life: 50 });
        expect(t.step([b], 120, 10)).toBeNull();
        t.pick('p', 121);
        expect(t.step([b], 121, 10)).toMatchObject({ speak: false });
        expect(left(t, [b], 121)).toBeCloseTo(1.6);
    });
    it('speaks once per spawn as the lead is crossed', () => {
        const t = createSafeRoom();
        const say = (now: number) => t.step([boss()], now, 5)!.speak;
        expect([say(100), say(103.5), say(104), say(108.4)]).toEqual([false, true, false, false]);
        // The real one arrives a second off the prediction: not spoken again.
        expect(t.step([boss(), room('s1', 109)], 109, 5)!.speak).toBe(false);
        expect(t.step([boss(), room('s1', 109)], 109 + 58, 5)!.speak).toBe(true);
    });
});
