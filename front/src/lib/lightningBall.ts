// 籠罩之神的奇蹟, the ball of 三王 and 四王: gone when its time or its hits run out.
import type { eventLightningBall } from '@/protocols';
import type { Mechanics } from '@/lib/overlayTiles';

/** How long a ball stays up: the one of fewer hits is the shorter. */
export const ballSecs = (total: number): number => (total > 8 ? 20 : 15);

export function createLightningBalls() {
    const balls = new Map<string, { endMs: number; hits: number; total: number }>();

    function apply(e: eventLightningBall) {
        if (e.Gone) balls.delete(e.Id);
        else balls.set(e.Id, { endMs: e.EndMs, hits: e.Left, total: e.Total });
    }

    /** The balls still up, by the boss that holds them. */
    function rows(nowMs: number, bossGone: (id: string) => boolean): Mechanics['balls'] {
        const out: Mechanics['balls'] = [];
        for (const [id, b] of balls) {
            if (nowMs >= b.endMs || bossGone(id)) { balls.delete(id); continue; }
            out.push({ id, left: (b.endMs - nowMs) / 1000, hits: b.hits, total: b.total });
        }
        return out;
    }

    return { apply, rows, reset: () => balls.clear() };
}
