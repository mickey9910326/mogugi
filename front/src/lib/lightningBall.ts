// 雷電球 of 三王 and 四王: gone when its time or its energy runs out.
import type { eventLightningBall } from '@/protocols';
import type { TimerRow } from '@/lib/safeRoom';

export function createLightningBalls() {
    const balls = new Map<string, { endMs: number; energy: number }>();

    function apply(e: eventLightningBall) {
        if (e.Gone) balls.delete(e.Id);
        else balls.set(e.Id, { endMs: e.EndMs, energy: e.Energy });
    }

    /** One row per ball; its bar is the energy left. */
    function rows(nowMs: number, bossGone: (id: string) => boolean): TimerRow[] {
        const out: TimerRow[] = [];
        for (const [id, b] of balls) {
            if (nowMs >= b.endMs || bossGone(id)) { balls.delete(id); continue; }
            out.push({ name: `雷電球 能量 ${Math.round(b.energy * 100)}%`, sec: Math.ceil((b.endMs - nowMs) / 1000), part: b.energy, calm: true });
        }
        return out;
    }

    return { apply, rows, reset: () => balls.clear() };
}
