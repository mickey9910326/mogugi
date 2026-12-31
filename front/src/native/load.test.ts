import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let load: typeof import('./load');
beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    vi.resetModules();
    load = await import('./load');
});
afterEach(() => vi.useRealTimers());

const work = (ms: number) => load.spend(() => { vi.setSystemTime(Date.now() + ms); });
const rest = () => Math.max(0, load.restUntil() - Date.now());

describe('spend', () => {
    it('rests ten times as long as the work took', () => {
        work(20);
        expect(rest()).toBe(200);
    });

    it('does not count work too short to matter', () => {
        work(3);
        expect(rest()).toBe(0);
    });

    it('counts work inside work once', () => {
        load.spend(() => { work(20); work(20); });
        expect(rest()).toBe(400);
    });

    it('still rests after work that throws', () => {
        expect(() => load.spend(() => { vi.setSystemTime(Date.now() + 20); throw new Error('x'); })).toThrow('x');
        expect(rest()).toBe(200);
        work(20);
        expect(rest()).toBeGreaterThan(200);
    });

    it('never stands still for long after one long job', () => {
        work(2500);
        expect(rest()).toBe(3000);
    });

    it('does not fall further and further behind under a timer that costs too much', () => {
        for (let i = 0; i < 3000; i++) {
            const next = Date.now() + 100;
            work(15);
            vi.setSystemTime(next);
        }
        expect(rest()).toBeLessThanOrEqual(3000);
    });

    it('takes a lower cap for the overlay', () => {
        load.setMaxRest(200);
        work(100);
        expect(rest()).toBe(200);
    });
});
