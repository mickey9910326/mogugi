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
        expect(left(t, [b, ...nine, room('s1', 108)], 109)).toBeCloseTo(108 + 62.7 - 109);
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
    it('speaks once per spawn as the lead is crossed', () => {
        const t = createSafeRoom();
        const say = (now: number) => t.step([boss()], now, 5)!.speak;
        expect([say(100), say(103.5), say(104), say(108.4)]).toEqual([false, true, false, false]);
        // The real one arrives a second off the prediction: not spoken again.
        expect(t.step([boss(), room('s1', 109)], 109, 5)!.speak).toBe(false);
        expect(t.step([boss(), room('s1', 109)], 109 + 58, 5)!.speak).toBe(true);
    });
});
