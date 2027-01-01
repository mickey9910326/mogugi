// Casts under way, from EventCastStart. Ms and the caller's clock are both this machine's (live only).
import type { EntityActor, EntityCondition } from '@/eventActor';
import type { eventBardsongPulse, eventCastStart } from '@/protocols';
import { activeCondition } from './overlayModel';

export const SKILL_PLAY = 10003;
export const SKILL_WAVE = 59005;
export const SKILL_RALLY = 58014;
const AWAKENING_CC = 516;
/** 戰吼 works on every beat of the song, the first one a beat after its start. */
const BEAT_MS = 10_200;
const LATE_MS = 1_300;
const WAVE_MAX_MS = 2_200;

export interface Casting {
    /** Scores being played by the owner and the party, with whole seconds to the next beat; first started first. `on`: a beat has come. */
    songs: { id: string; sec: number; on: boolean }[];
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
    const songs = [...play.values()].filter(c => !c.Stop).sort((a, b) => a.Ms - b.Ms).flatMap(c => {
        // Earlier pulses are of the song before.
        const last = pulses.reduce((m, p) => p.Id === c.Id && !p.Stop && p.At * 1000 > c.Ms + BEAT_MS / 2 ? Math.max(m, p.At * 1000) : m, 0);
        // A beat that stays away is another kind of song, or a stop that was missed.
        if (o.now - Math.max(c.Ms, c.At * 1000, last && last + 1000) >= BEAT_MS + LATE_MS) return [];
        const passed = o.now - c.Ms;
        // At is in whole seconds, so a pulse only tells which beat it was.
        const beats = Math.max(0, Math.floor((passed - LATE_MS) / BEAT_MS), last && Math.round((last + 500 - c.Ms) / BEAT_MS));
        return [{ id: c.Id, sec: Math.max(1, Math.ceil(((beats + 1) * BEAT_MS - passed) / 1000)), on: beats > 0 }];
    });
    return { songs, wave: [...wave.values()].some(c => !c.Stop && o.now - c.Ms < WAVE_MAX_MS) };
}

/** 覺醒 for the one who cast 力量團聚, who gets none: what the party got from that cast. */
export function awakeningGiven(
    casts: readonly eventCastStart[], actors: Record<string, EntityActor>, o: { ownerId: string; party: readonly string[]; now: number },
): EntityCondition | null {
    const at = (casts.findLast(c => c.SkillId === SKILL_RALLY && c.Id === o.ownerId)?.Ms ?? 0) / 1000;
    if (!at) return null;
    let best: EntityCondition | null = null;
    for (const id of o.party) {
        const c = id !== o.ownerId && actors[id] && activeCondition(actors[id].conditionMap, AWAKENING_CC, o.now);
        if (c && c.At >= at - 1 && c.At <= at + 4 && c.DisableAt > (best?.DisableAt ?? 0)) best = c;
    }
    return best;
}
