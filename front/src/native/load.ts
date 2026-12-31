// The scripts run in an interpreter, on data that grows all session: work that follows
// new data is spaced out by what it costs, so together it stays a small part of one core.
const MAX_LOAD = 0.1;
/** Shorter work is not worth waiting for. */
const FREE_MS = 3;
/** Rest is capped: what is on screen may cost more for a while, but never stands still. */
let maxRest = 3000;
let until = 0;
let inside = false;

/** For a script whose windows must keep up with the clock. */
export function setMaxRest(ms: number): void { maxRest = ms; }

/** When work that nobody waits for may run again. */
export const restUntil = (): number => until;

/** Runs `f` and rests after it in proportion to its cost; work inside work counts once. */
export function spend(f: () => void): void {
    if (inside) { f(); return; }
    const from = Date.now();
    inside = true;
    try { f(); } finally {
        inside = false;
        const now = Date.now();
        const cost = now - from;
        if (cost > FREE_MS) until = Math.min(Math.max(until, now) + cost / MAX_LOAD, now + maxRest);
    }
}
