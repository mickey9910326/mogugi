// The same CC told of several players at once becomes one reminder.
import type { AlertFire } from './alertRules';

/** What is known of a reminder before it is told. `group`: the CC, the kind and the seconds. */
export interface Told extends AlertFire {
    group?: string;
    name?: string;
    /** Its sentences with something else in the place of the name. */
    say?: (name: { text: string; voice: string }) => { text: string; voiceText: string };
}

/** One song ended within 0.28 s on all who had it; the rest is for the steps in between. */
const WAIT_SEC = 0.6;
const COUNTS = ['兩', '三', '四', '五', '六', '七'];
const EVERYONE = '全隊';
const countName = (n: number) => (COUNTS[n - 2] ? `${COUNTS[n - 2]}人` : `${n} 人`);
/** What the voice can say in the place of a name. */
export const GROUP_NAMES: readonly string[] = [EVERYONE, ...COUNTS.map(c => `${c}人`)];

export function createPartyNotices() {
    let held = new Map<string, { at: number; fires: Told[] }>();
    /** The casts behind each text of several players: it stays while one of them does. */
    const casts = new Map<string, string[]>();
    let n = 0;

    function joined(fires: Told[], all: boolean): AlertFire {
        const name = all ? { text: EVERYONE, voice: EVERYONE } : { text: `${fires.length} 人`, voice: countName(fires.length) };
        const castKey = `party:${++n}`;
        casts.set(castKey, fires.map(f => f.castKey));
        return { ...fires[0], ...fires[0].say!(name), actorId: 'party', castKey, ...(all ? {} : { sub: fires.map(f => f.name).join('、') }) };
    }

    /** Oneself is told apart, unless it is the whole party. */
    function told(fires: Told[], i: { ownerId: string; partySize: number }): AlertFire[] {
        const own = fires.filter(f => f.actorId === i.ownerId);
        const mates = fires.filter(f => f.actorId !== i.ownerId);
        const covered = own.every(o => mates.some(m => (m.showText || !o.showText) && (m.voice || !o.voice)));
        if (mates.length && own.length && covered && mates.length + 1 === i.partySize) return [joined([...mates, ...own], true)];
        return [...own, ...(mates.length > 1 ? [joined(mates, false)] : mates)];
    }

    /** `expected`: how many players each group is watched on; with all of them in there is nothing to wait for. */
    function step(i: { now: number; fires: Told[]; ccLive: Set<string>; expected: Map<string, number>; ownerId: string; partySize: number }): { fires: AlertFire[]; ccLive: Set<string> } {
        const out: AlertFire[] = [];
        for (const f of i.fires) {
            if (!f.group) { out.push(f); continue; }
            const g = held.get(f.group);
            if (g) g.fires.push(f); else held.set(f.group, { at: i.now, fires: [f] });
        }
        for (const [key, g] of held) {
            const waited = i.now - g.at;
            if (waited >= 0 && waited < WAIT_SEC && g.fires.length < (i.expected.get(key) ?? 0)) continue;
            held.delete(key);
            // Renewed or judged no more while it waited.
            out.push(...told(g.fires.filter(f => i.ccLive.has(f.castKey)), i));
        }
        const live = new Set(i.ccLive);
        for (const [key, of] of casts) if (of.some(c => i.ccLive.has(c))) live.add(key); else casts.delete(key);
        return { fires: out, ccLive: live };
    }
    return { step, reset: () => { held = new Map(); casts.clear(); } };
}
