// Casts under way, from EventCastStart. Ms and the caller's clock are both this machine's (live only).
import type { eventBardsongPulse, eventCastStart } from '@/protocols';

export const SKILL_PLAY = 10003;
export const SKILL_WAVE = 59005;
const FIRST_PULSE_MS = 10_200;
const PLAY_GIVE_UP_MS = 11_500;
const WAVE_MAX_MS = 2_200;

export interface Casting {
    /** Scores being played by the owner and the party, with whole seconds to the first pulse; soonest first. */
    songs: { id: string; sec: number }[];
    /** 崩壞的波動 is being cast. */
    wave: boolean;
}

export function castingNow(
    casts: readonly eventCastStart[], pulses: readonly eventBardsongPulse[],
    o: { ownerId: string; party: readonly string[]; now: number },
): Casting {
    const play = new Map<string, eventCastStart>();
    // Latest word per caster; a newer state replaces the older one.
    const wave = new Map<string, eventCastStart>();
    for (const c of casts) {
        if (c.SkillId === SKILL_PLAY && (c.Id === o.ownerId || o.party.includes(c.Id))) play.set(c.Id, c);
        if (c.SkillId === SKILL_WAVE && (!o.party.length || c.Id === o.ownerId || o.party.includes(c.Id))) wave.set(c.Id, c);
    }
    const songs = [...play.values()]
        // The first pulse ends the wait; earlier ones are of the song before.
        .filter(c => !c.Stop && o.now - c.Ms < PLAY_GIVE_UP_MS
            && !pulses.some(p => p.Id === c.Id && !p.Stop && p.At * 1000 > c.Ms + FIRST_PULSE_MS / 2))
        .sort((a, b) => a.Ms - b.Ms)
        .map(c => ({ id: c.Id, sec: Math.max(1, Math.ceil((FIRST_PULSE_MS - (o.now - c.Ms)) / 1000)) }));
    return { songs, wave: [...wave.values()].some(c => !c.Stop && o.now - c.Ms < WAVE_MAX_MS) };
}
