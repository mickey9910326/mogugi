// 四王安全屋: predicted from the boss's appearance, then synced on each appearance seen.
export const SAFE_ROOM_BOSS = 7615;
export const SAFE_ROOM_RACE = 7622;
const FIRST_AFTER = 8.4;
export const SAFE_ROOM_PERIOD = 62.7;
const PERIOD = SAFE_ROOM_PERIOD;
/** Appearances this soon after the boss are the opening nine, not a safe room. */
const OPENING = 5;
/** A predicted one this far gone was missed. */
const MISSED = 3;

export interface SafeRoomActor {
    id: string; raceId: number; appearAt?: number; maxLife?: number; life?: number; alive: boolean;
}
export interface TimerRow { name: string; sec: number; /** Bar left, 0..1. */ part: number; /** Never turns to the warning colour. */ calm?: boolean }

export function createSafeRoom() {
    let bossId = '';
    let attached = false;
    let last: number | null = null;
    let spoken = -Infinity;
    const seen = new Set<string>();

    const reset = () => { bossId = ''; attached = false; last = null; spoken = -Infinity; seen.clear(); };

    /** Null while nothing can be told; `speak` is true once per spawn, as `lead` is crossed. */
    function step(actors: readonly SafeRoomActor[], now: number, lead: number): { remaining: number; speak: boolean } | null {
        let boss: SafeRoomActor | undefined;
        const rooms: SafeRoomActor[] = [];
        for (const a of actors) {
            if (a.raceId === SAFE_ROOM_RACE) rooms.push(a);
            else if (a.raceId === SAFE_ROOM_BOSS && (!boss || (a.appearAt ?? 0) > (boss.appearAt ?? 0))) boss = a;
        }
        if (!boss?.alive || boss.appearAt === undefined) return null;
        const t0 = boss.appearAt;
        if (boss.id !== bossId) {
            reset();
            bossId = boss.id;
            // Attached mid-fight: the boss's appear time is only the attach time.
            attached = (boss.life !== undefined && boss.maxLife !== undefined && boss.life < boss.maxLife)
                || rooms.some(r => r.appearAt! >= t0 && r.appearAt! <= t0 + 1);
        }
        for (const r of rooms) {
            if (seen.has(r.id) || r.appearAt === undefined) continue;
            seen.add(r.id);
            if (r.appearAt - t0 <= (attached ? 1 : OPENING)) continue;
            if (last === null || r.appearAt > last) last = r.appearAt;
        }
        if (last === null && attached) return null;
        let next = last === null ? t0 + FIRST_AFTER : last + PERIOD;
        while (now > next + MISSED) next += PERIOD;
        const remaining = next - now;
        // A real appearance moves the prediction by a second or so; that is the same spawn.
        const speak = remaining > 0 && remaining <= lead && next - spoken > PERIOD / 2;
        if (speak) spoken = next;
        return { remaining, speak };
    }

    return { step, reset };
}
