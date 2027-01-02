// 二王's four rocks at half life, told before they land.
import type { RocksSoon } from '@/lib/fieldMarks';

export const ROCK_BOSS = 7602;
/** Life in percent from which the rocks are announced; it then stops at HALF until they land. */
const NEAR = 53;
const HALF = 50.05;
const FALL_MS = 2500;
/** Practice starts at half life and waits up to 30 s for the sign; longer means it was missed. */
const MISSED_MS = 60_000;
/** The rocks were missed when they are this late. */
const LATE_MS = 2000;

export function createRocksSoon() {
    let bossId = '';
    let above = false;
    let done = false;
    let halfAt: number | null = null;
    let sign: { id: string; ms: number } | null = null;

    const clear = () => { bossId = ''; above = false; done = false; halfAt = null; };
    const reset = () => { clear(); sign = null; };

    /** The boss's rumble; it also ends every wave, so it only counts near half life. */
    const rumble = (id: string, ms: number) => { sign = { id, ms }; };

    function step(boss: { id: string; pct: number } | null, landed: boolean, nowMs: number): RocksSoon | null {
        if (!boss) { reset(); return null; }
        if (boss.id !== bossId) { clear(); bossId = boss.id; }
        if (boss.pct > NEAR) { above = true; done = false; halfAt = null; sign = null; return null; }
        if (landed) done = true;
        if (done) return null;
        if (sign?.id === boss.id) {
            const left = sign.ms + FALL_MS - nowMs;
            if (left > -LATE_MS) return { sec: Math.max(0, Math.ceil(left / 1000)) };
            done = true;
            return null;
        }
        if (boss.pct > HALF) { above = true; halfAt = null; return { sec: null }; }
        // First seen at half life or below: the rocks may have come and gone.
        if (!above || boss.pct < 100 - HALF) return null;
        halfAt ??= nowMs;
        return nowMs - halfAt < MISSED_MS ? { sec: null } : null;
    }

    return { rumble, step, reset };
}
