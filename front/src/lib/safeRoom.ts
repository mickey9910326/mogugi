// 四王安全屋: predicted from the boss's appearance, then synced on each appearance seen.
export const SAFE_ROOM_BOSS = 7615;
export const SAFE_ROOM_RACE = 7622;
const FIRST_AFTER = 8.4;
const PERIOD = 62.7;
/** The first one comes this soon, in whole seconds: a longer lead is told when the boss appears. */
export const FIRST_SEC = Math.floor(FIRST_AFTER);
/** An appearance seen within this long of its second is timed by the moment it is seen. */
const FRESH = 1.5;
/** Appearances this soon after the boss are the opening nine, not a safe room. */
const OPENING = 5;
/** A player is picked this long before the room appears. */
const PICK_AHEAD = 1.6;
/** A pick is over by then, also when its room was never seen. */
const PICK_KEPT = 20;
/** A predicted one this far gone was missed. */
const MISSED = 3;

export interface SafeRoomActor {
    id: string; raceId: number; appearAt?: number; maxLife?: number; life?: number; alive: boolean;
}

export function createSafeRoom() {
    let bossId = '';
    let attached = false;
    let start = 0;
    let last: number | null = null;
    let spoken = -Infinity;
    const seen = new Set<string>();
    let picked: { id: string; at: number } | null = null;

    const forget = () => { bossId = ''; attached = false; last = null; spoken = -Infinity; seen.clear(); };
    /** Appearances are in whole seconds, rounded down. */
    const exact = (at: number, now: number) => (now - at < FRESH ? Math.max(at, Math.min(at + 1, now)) : at + 0.5);
    const reset = () => { forget(); picked = null; };

    /** The room is about to come to player `id`; `at` in seconds. */
    const pick = (id: string, at: number) => { picked = { id, at }; };

    /** Who has the room, from the pick until the room is gone. */
    function target(actors: readonly SafeRoomActor[], now: number): string | null {
        if (!picked) return null;
        // Appearances are in whole seconds.
        const from = Math.floor(picked.at);
        const rooms = actors.filter(a => a.raceId === SAFE_ROOM_RACE && (a.appearAt ?? 0) >= from);
        if (now - picked.at > PICK_KEPT || (rooms.length > 0 && rooms.every(r => !r.alive))) picked = null;
        return picked?.id ?? null;
    }

    /** Null while nothing can be told; `speak` is true once per spawn, as `lead` is crossed. */
    function step(actors: readonly SafeRoomActor[], now: number, lead: number): { bossId: string; remaining: number; speak: boolean } | null {
        let boss: SafeRoomActor | undefined;
        const rooms: SafeRoomActor[] = [];
        for (const a of actors) {
            if (a.raceId === SAFE_ROOM_RACE) rooms.push(a);
            else if (a.raceId === SAFE_ROOM_BOSS && (!boss || (a.appearAt ?? 0) > (boss.appearAt ?? 0))) boss = a;
        }
        if (!boss?.alive || boss.appearAt === undefined) return null;
        const t0 = boss.appearAt;
        if (boss.id !== bossId) {
            forget();
            bossId = boss.id;
            start = exact(t0, now);
            // Attached mid-fight: the boss's appear time is only the attach time.
            attached = (boss.life !== undefined && boss.maxLife !== undefined && boss.life < boss.maxLife)
                || rooms.some(r => r.appearAt! >= t0 && r.appearAt! <= t0 + 1);
        }
        for (const r of rooms) {
            if (seen.has(r.id) || r.appearAt === undefined) continue;
            seen.add(r.id);
            if (r.appearAt - t0 <= (attached ? 1 : OPENING)) continue;
            if (last !== null && r.appearAt <= last) continue;
            const due = picked ? picked.at + PICK_AHEAD : -Infinity;
            last = Math.abs(due - r.appearAt) < 2 ? due : exact(r.appearAt, now);
        }
        // A pick also tells the time when the fight was joined midway; it needs no countdown by voice.
        if (last === null && attached && picked && picked.at > t0) {
            last = picked.at + PICK_AHEAD - PERIOD;
            spoken = picked.at + PICK_AHEAD;
        }
        if (last === null && attached) return null;
        let next = last === null ? start + FIRST_AFTER : last + PERIOD;
        while (now > next + MISSED) next += PERIOD;
        // The pick tells the time better than the count since the last one.
        if (picked && picked.at > t0 && now < picked.at + PICK_AHEAD) next = picked.at + PICK_AHEAD;
        const remaining = next - now;
        // A real appearance moves the prediction by a second or so; that is the same spawn.
        const speak = remaining > 0 && remaining <= lead && next - spoken > PERIOD / 2;
        if (speak) spoken = next;
        return { bossId, remaining, speak };
    }

    return { step, pick, target, reset };
}
