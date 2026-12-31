// Casts under way, from EventCastStart. Ms and the caller's clock are both this machine's (live only).
import type { eventBardsongPulse, eventCastStart } from '@/protocols';

export const SKILL_PLAY = 10003;
export const SKILL_WAVE = 59005;
const FIRST_PULSE_MS = 10_200;
const PLAY_GIVE_UP_MS = 11_500;
const WAVE_MAX_MS = 2_200;

export interface Casting {
    /** Whole seconds to the owner's first 戰吼 pulse; null when not being started. */
    warcry: number | null;
    /** 崩壞的波動 is being cast. */
    wave: boolean;
}

export function castingNow(
    casts: readonly eventCastStart[], pulses: readonly eventBardsongPulse[],
    o: { ownerId: string; party: readonly string[]; now: number },
): Casting {
    let play: number | null = null;
    // Latest word per caster; a newer state replaces the older one.
    const wave = new Map<string, eventCastStart>();
    for (const c of casts) {
        if (c.SkillId === SKILL_PLAY && c.Id === o.ownerId) play = c.Ms;
        if (c.SkillId === SKILL_WAVE && (!o.party.length || c.Id === o.ownerId || o.party.includes(c.Id))) wave.set(c.Id, c);
    }
    let warcry: number | null = null;
    if (play !== null && o.now - play < PLAY_GIVE_UP_MS) {
        const from = Math.floor(play / 1000);
        // A stop in the starting second belongs to the song this one replaced.
        const over = pulses.some(p => p.Id === o.ownerId && (p.Stop ? p.At > from : p.At >= from));
        if (!over) warcry = Math.max(1, Math.ceil((FIRST_PULSE_MS - (o.now - play)) / 1000));
    }
    return { warcry, wave: [...wave.values()].some(c => !c.Stop && o.now - c.Ms < WAVE_MAX_MS) };
}
