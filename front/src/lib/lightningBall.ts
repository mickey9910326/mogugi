// 雷電球 of 三王 and 四王: gone when its time or its energy runs out.
import type { eventLightningBall } from '@/protocols';
import type { Mechanics } from '@/lib/overlayTiles';

export function createLightningBalls() {
    const balls = new Map<string, { endMs: number; energy: number }>();

    function apply(e: eventLightningBall) {
        if (e.Gone) balls.delete(e.Id);
        else balls.set(e.Id, { endMs: e.EndMs, energy: e.Energy });
    }

    /** The balls still up, by the boss that holds them. */
    function rows(nowMs: number, bossGone: (id: string) => boolean): Mechanics['balls'] {
        const out: Mechanics['balls'] = [];
        for (const [id, b] of balls) {
            if (nowMs >= b.endMs || bossGone(id)) { balls.delete(id); continue; }
            out.push({ id, left: (b.endMs - nowMs) / 1000, energy: b.energy });
        }
        return out;
    }

    return { apply, rows, reset: () => balls.clear() };
}
