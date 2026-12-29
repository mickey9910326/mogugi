// The scripts run in an interpreter, on data that grows all session: work that follows
// new data is spaced out by what it costs, so together it stays a small part of one core.
const MAX_LOAD = 0.1;
/** Shorter work is not worth waiting for. */
const FREE_MS = 3;
let until = 0;
let inside = false;

/** When work that nobody waits for may run again. */
export const restUntil = (): number => until;

/** Runs `f` and rests after it in proportion to its cost; work inside work counts once. */
export function spend(f: () => void): void {
    if (inside) { f(); return; }
    const from = Date.now();
    inside = true;
    try { f(); } finally {
        inside = false;
        const cost = Date.now() - from;
        if (cost > FREE_MS) until = Math.max(until, Date.now()) + cost / MAX_LOAD;
    }
}
