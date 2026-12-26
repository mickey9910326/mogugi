// extraInfo.ts — star chart, cards, combat traits and pets as the equipment tab lists them (pure; no Vue).
// Nothing is calculated from them, and every name may be missing: the game data can be older than the tables.
import type { ownerPet } from '@/protocols';
import { ASTROLOGY_SLOTS } from '@/vendor/gear/keys.js';
import { stripRaceSuffix } from './util';

type Row = Record<string, unknown>;
type Names = Record<number, string>;

const TABLES = ['astrologist_effect', 'astrologist_effect_skill', 'astrologist_card', 'astrologist_card_grade',
    'astrologist_card_type', 'astrologist_card_synergy'] as const;
export type ExtraTables = Record<typeof TABLES[number], Row[]>;

export const NO_EXTRA = Object.fromEntries(TABLES.map(name => [name, []])) as unknown as ExtraTables;

/** A missing table is empty, and what it names goes by number. */
export async function loadExtraTables(db: { getGearTable(name: string): Promise<Row[]> }): Promise<ExtraTables> {
    const rows = await Promise.all(TABLES.map(name => db.getGearTable(name).catch((): Row[] => [])));
    return Object.fromEntries(TABLES.map((name, i) => [name, rows[i]])) as unknown as ExtraTables;
}

const text = (v: unknown) => typeof v === 'string' ? v : '';
/** `{0}` is var1. A number that is not known is a question mark. */
const fill = (template: unknown, vars: Row | undefined) =>
    text(template).replace(/\{(\d)\}/g, (_, n) => `${vars?.[`var${Number(n) + 1}`] ?? '?'}`);

export interface ChartSkill { skill: number; name: string; effects: { name: string; text: string }[] }

/** The filled slots of a chart, by skill. */
export function chartRows(chart: number[][], tables: ExtraTables, skillNames: Names): ChartSkill[] {
    return ASTROLOGY_SLOTS.map(([skill], i) => ({
        skill,
        name: skillNames[skill] ?? `#${skill}`,
        effects: (chart[i] ?? []).filter(Boolean).map(id => {
            const row = tables.astrologist_effect.find(r => r.effect_id === id);
            const own = tables.astrologist_effect_skill.find(r => r.effect_id === id && r.skill_id === skill);
            return { name: text(row?.local_name) || `#${id}`, text: text(own?.description) || text(row?.description) };
        }),
    })).filter(s => s.effects.length);
}

export interface DeckCard { id: number; name: string; type: string; level: number | null; text: string }

/**
 * Whether a card that is there twice counts twice for its type is not known: a bonus is only listed when
 * different cards are enough for it, and `open` tells that one hangs on such a card.
 */
export function deckInfo(deck: number[], levels: number[] | null, tables: ExtraTables) {
    const card = (id: number) => tables.astrologist_card.find(r => r.card_id === id);
    const typeName = (type: unknown) => text(tables.astrologist_card_type.find(r => r.card_type === type)?.local_name);
    const met = (ids: number[]) => tables.astrologist_card_synergy.filter(s =>
        ids.filter(id => card(id)?.card_type === s.card_type).length >= Number(s.card_type_count));
    const ids = deck.filter(Boolean);
    const sure = met([...new Set(ids)]);
    return {
        cards: deck.map((id): DeckCard | null => {
            if (!id) return null;
            const row = card(id), level = levels?.[id - 1] ?? null;
            const grade = tables.astrologist_card_grade.find(r => r.card_id === id && r.grade === level);
            return { id, name: text(row?.local_name) || `#${id}`, type: typeName(row?.card_type), level, text: fill(row?.description, grade) };
        }),
        bonuses: sure.map(s => `${typeName(s.card_type)} ${s.card_type_count} 張：${fill(s.description, s)}`),
        open: met(ids).length > sure.length,
    };
}

/** The cards that are not in the deck. */
export const otherCards = (deck: number[] | null, levels: number[], tables: ExtraTables) => levels
    .map((level, i) => ({ id: i + 1, level, name: text(tables.astrologist_card.find(r => r.card_id === i + 1)?.local_name) || `#${i + 1}` }))
    .filter(c => !deck?.includes(c.id));

/** The combat traits (戰鬥特性) among the skills, both ends included. */
const COMBAT_TRAITS = [[58000, 58018], [58200, 58202]];

export const traitRows = (skillRanks: Record<string, number>, skillNames: Names) => Object.entries(skillRanks)
    .map(([key, rank]) => ({ id: Number(key), name: skillNames[Number(key)] ?? `#${key}`, rank }))
    .filter(({ id }) => COMBAT_TRAITS.some(([from, to]) => id >= from && id <= to))
    .sort((a, b) => a.id - b.id);

/** The one place that decides it: as in the character window, the current level counts in. Null when not read. */
export const shownCumulatedLevel = ({ level, cumulatedLevel }: ownerPet) =>
    level === undefined || cumulatedLevel === undefined ? null : cumulatedLevel + level;

/** Kinds by name, as two races may be one kind to the player; in the order of the list. */
export function petRows(pets: ownerPet[], raceNames: Names) {
    const kinds = new Map<string, ownerPet[]>();
    for (const pet of pets) {
        const full = raceNames[pet.race];
        const name = full ? stripRaceSuffix(pet.race, full) : `#${pet.race}`;
        kinds.set(name, [...(kinds.get(name) ?? []), pet]);
    }
    const levelText = (pet: ownerPet) => {
        const total = shownCumulatedLevel(pet);
        return `Lv.${pet.level}${total === null ? '' : `（累積 ${total}）`}`;
    };
    return [...kinds].map(([name, list]) => ({
        name, count: list.length,
        levels: list.filter(p => p.level !== undefined).sort((a, b) => b.level! - a.level!).map(levelText),
    }));
}
