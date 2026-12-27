// extraInfo.ts — star chart, cards, combat traits, pets and doll bags as the equipment tab lists them (pure; no Vue).
// Nothing is calculated from them, and every name may be missing: the game data can be older than the tables.
import type { ownerDolls, ownerPet } from '@/protocols';
import { ASTROLOGY_SLOTS } from '@/vendor/gear/keys.js';
import { stripId } from './entityView';
import { stripRaceSuffix } from './util';

type Row = Record<string, unknown>;
type Names = Record<number, string>;

const TABLES = ['astrologist_effect', 'astrologist_effect_skill', 'astrologist_card', 'astrologist_card_grade',
    'astrologist_card_type', 'astrologist_card_synergy', 'specialization'] as const;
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

export interface ChartSkill { skill: number; name: string; effects: { icon: number | null; name: string; text: string }[] }

/** The filled slots of a chart, by skill. */
export function chartRows(chart: number[][], tables: ExtraTables, skillNames: Names): ChartSkill[] {
    return ASTROLOGY_SLOTS.map(([skill], i) => ({
        skill,
        name: skillNames[skill] ?? `#${skill}`,
        effects: (chart[i] ?? []).filter(Boolean).map(id => {
            const row = tables.astrologist_effect.find(r => r.effect_id === id);
            const own = tables.astrologist_effect_skill.find(r => r.effect_id === id && r.skill_id === skill);
            return { icon: row ? id : null, name: text(row?.local_name) || `#${id}`, text: text(own?.description) || text(row?.description) };
        }),
    })).filter(s => s.effects.length);
}

/** `icon` is null when the game data does not know the card. */
export interface DeckCard { icon: number | null; name: string; type: string; level: number | null; text: string }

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
            return { icon: row ? id : null, name: text(row?.local_name) || `#${id}`, type: typeName(row?.card_type), level, text: fill(row?.description, grade) };
        }),
        bonuses: sure.map(s => `${typeName(s.card_type)} ${s.card_type_count} 張：${fill(s.description, s)}`),
        open: met(ids).length > sure.length,
    };
}

/** The cards that are not in the deck, by type; those whose type is not known come last. */
export function cardGroups(deck: number[] | null, levels: number[], tables: ExtraTables) {
    const cards = levels.map((level, i) => {
        const row = tables.astrologist_card.find(r => r.card_id === i + 1);
        return { id: i + 1, level, name: text(row?.local_name) || `#${i + 1}`, type: row?.card_type };
    }).filter(c => !deck?.includes(c.id));
    const types = tables.astrologist_card_type.map(r => ({ type: Number(r.card_type) as number | null, name: text(r.local_name) }));
    const typeOf = (c: { type: unknown }) => types.find(t => t.type === c.type)?.type ?? null;
    return [...types, { type: null, name: '' }]
        .map(t => ({ ...t, cards: cards.filter(c => typeOf(c) === t.type).map(({ id, name, level }) => ({ id, name, level })) }))
        .filter(t => t.cards.length);
}

/** The combat traits (戰鬥特性) among the skills, both ends included. */
const COMBAT_TRAITS = [[58000, 58018], [58200, 58202]];

/** These share a padlock in the skill table, which tells nothing. */
const PADLOCKED = [58002, 58003, 58004, 58015, 58017];

export type TraitIcon = { kind: 'skill'; id: number } | { kind: 'trait_card'; id: number; category: number };

/** The one place that decides it; null for none. Those with the padlock have the picture of their card instead. */
export function traitIcon(id: number, tables: ExtraTables): TraitIcon | null {
    if (!PADLOCKED.includes(id)) return { kind: 'skill', id };
    const row = tables.specialization.find(r => r.skill_id === id);
    return row ? { kind: 'trait_card', id, category: Number(row.category) } : null;
}

export const traitRows = (skillRanks: Record<string, number>, skillNames: Names, tables: ExtraTables) => Object.entries(skillRanks)
    .map(([key, rank]) => ({ id: Number(key), icon: traitIcon(Number(key), tables), name: skillNames[Number(key)] ?? `#${key}`, rank }))
    .filter(({ id }) => COMBAT_TRAITS.some(([from, to]) => id >= from && id <= to))
    .sort((a, b) => a.id - b.id);

/** The one place that decides it: as in the character window, the current level counts in. Null when not read. */
export const shownCumulatedLevel = ({ level, cumulatedLevel }: ownerPet) =>
    level === undefined || cumulatedLevel === undefined ? null : cumulatedLevel + level;

export interface PetRow { name: string; level: number | null; total: number | null }

/** One row for each pet: the highest cumulated level first, then the current one, then by name. Unread levels come last. */
export function petRows(pets: ownerPet[], raceNames: Names): PetRow[] {
    return pets.map(pet => {
        const full = raceNames[pet.race];
        return { name: full ? stripRaceSuffix(pet.race, full) : `#${pet.race}`, level: pet.level ?? null, total: shownCumulatedLevel(pet) };
    }).sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || (b.level ?? -1) - (a.level ?? -1) || a.name.localeCompare(b.name, 'zh-Hant'));
}

export interface DollRow { name: string; out: boolean }

/** One row for each bag, those with their dolls out first. Names write an & twice. */
export function dollRows({ owned, active }: ownerDolls, itemNames: Names): DollRow[] {
    const left = [...active ?? []];
    return owned.map(id => {
        const at = left.indexOf(id);
        if (at >= 0) left.splice(at, 1);
        return { name: stripId(itemNames[id], `#${id}`).replaceAll('&&', '&'), out: at >= 0 };
    }).sort((a, b) => Number(b.out) - Number(a.out) || a.name.localeCompare(b.name, 'zh-Hant'));
}
