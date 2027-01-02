// Boss mechanic objects on the arena's clock face, reduced from EventFieldMark.
import type { eventFieldMark } from '@/protocols';

const ROCK_KEPT_SEC = 90;
/** An orb whose entity has not turned up by then is not coming. */
const ORB_WAIT_SEC = 10;

export type RockState = 'on' | 'lit' | 'done';
export interface RockView { clock: number; state: RockState }
export interface OrbView { clock: number; life: number | null; max: number | null }
/** Rocks about to land at 3, 6, 9 and 12; `sec` is null until the boss gives the sign. */
export interface RocksSoon { sec: number | null }
export interface FieldView { rocks: RockView[]; orbs: OrbView[]; soon?: RocksSoon }
export const EMPTY_FIELD: FieldView = { rocks: [], orbs: [] };

/** An orb's entity: null = dead or gone, undefined = no entity. */
export type OrbLife = { life?: number; max?: number } | null | undefined;

interface Mark { kind: 'rock' | 'orb'; clock: number; state: RockState; at: number; seen: boolean }

export function createFieldMarks() {
    const marks = new Map<string, Mark>();

    function apply(e: eventFieldMark) {
        if (e.State === 'soon' || e.Kind === 'room') return; // see rocksSoon and safeRoom
        if (e.State === 'gone') { marks.delete(e.Id); return; }
        const cur = marks.get(e.Id);
        if (cur?.kind === e.Kind) { cur.clock = e.Clock; cur.state = e.State; return; }
        for (const [id, m] of marks) if (m.kind === e.Kind && m.clock === e.Clock) marks.delete(id);
        marks.set(e.Id, { kind: e.Kind, clock: e.Clock, state: e.State, at: e.At, seen: false });
    }

    function view(now: number, lookup: (id: string) => OrbLife): FieldView {
        if (!marks.size) return EMPTY_FIELD;
        const out: FieldView = { rocks: [], orbs: [] };
        for (const [id, m] of marks) {
            if (m.kind === 'rock') {
                if (now - m.at >= ROCK_KEPT_SEC) marks.delete(id);
                else out.rocks.push({ clock: m.clock, state: m.state });
                continue;
            }
            const l = lookup(id);
            // An entity seen before and now dropped is gone too.
            if (l === null || (l === undefined && (m.seen || now - m.at >= ORB_WAIT_SEC))) { marks.delete(id); continue; }
            m.seen ||= l !== undefined;
            out.orbs.push({ clock: m.clock, life: l?.life ?? null, max: l?.max ?? null });
        }
        if (!marks.size) return EMPTY_FIELD;
        out.rocks.sort((a, b) => a.clock - b.clock);
        out.orbs.sort((a, b) => a.clock - b.clock);
        return out;
    }

    return { apply, view, reset: () => marks.clear() };
}
