import { describe, expect, it, vi } from 'vitest';
import { NO_EXTRA, cardGroups, chartRows, deckInfo, dollRows, loadExtraTables, petRows, shownCumulatedLevel, traitIcon, traitRows, type ExtraTables } from './extraInfo';

const tables: ExtraTables = {
    ...NO_EXTRA,
    astrologist_card: [
        { card_id: 1, local_name: '力量', card_type: 1, description: '傷害增加{0}%' },
        { card_id: 2, local_name: '皇帝', card_type: 1, description: '暴擊{0}%，再{1}%' },
        { card_id: 7, local_name: '節制', card_type: 2, description: '支援' },
    ],
    astrologist_card_grade: [{ card_id: 1, grade: 5, var1: 15.5, var2: 0 }],
    astrologist_card_type: [{ card_type: 1, local_name: '攻擊' }, { card_type: 2, local_name: '支援' }],
    astrologist_card_synergy: [
        { card_type: 1, card_type_count: 2, description: '魔法攻擊力增加{0}', var1: 50 },
        { card_type: 1, card_type_count: 3, description: '魔法攻擊力增加{0}', var1: 100 },
    ],
};

describe('loadExtraTables', () => {
    it('goes on without the tables an older game data lacks', async () => {
        const getGearTable = vi.fn(async (name: string) => {
            if (name !== 'astrologist_card') throw new Error('no such table');
            return [{ card_id: 1 }];
        });
        expect(await loadExtraTables({ getGearTable })).toEqual({ ...NO_EXTRA, astrologist_card: [{ card_id: 1 }] });
    });
});

describe('chartRows', () => {
    it('names the filled slots by skill', () => {
        const chart = [4, 7, 6, 7, 7, 7, 7, 3, 5].map(n => Array(n).fill(0));
        chart[0][2] = 8; chart[8][0] = 9;
        const t = { ...tables, astrologist_effect: [{ effect_id: 8, local_name: '暴擊', description: '一般' }] };
        expect(chartRows(chart, t, { 27200: '鐮刀斬擊' })).toEqual([
            { skill: 27200, name: '鐮刀斬擊', effects: [{ icon: 8, name: '暴擊', text: '一般' }] },
            { skill: 27210, name: '#27210', effects: [{ icon: null, name: '#9', text: '' }] },
        ]);
    });
});

describe('deckInfo', () => {
    it('fills the numbers of the level in, and a question mark without one', () => {
        const levels = Array(22).fill(5);
        expect(deckInfo([1, 0, 9, 0, 0], levels, tables).cards).toEqual([
            { icon: 1, name: '力量', type: '攻擊', level: 5, text: '傷害增加15.5%' }, null, { icon: null, name: '#9', type: '', level: 5, text: '' }, null, null,
        ]);
        expect(deckInfo([1, 0, 0, 0, 0], null, tables).cards[0]).toMatchObject({ level: null, text: '傷害增加?%' });
    });
    it('counts a card that is there twice only as open', () => {
        expect(deckInfo([1, 2, 7, 0, 0], null, tables)).toMatchObject({ bonuses: ['攻擊 2 張：魔法攻擊力增加50'], open: false });
        expect(deckInfo([1, 1, 0, 0, 0], null, tables)).toMatchObject({ bonuses: [], open: true });
        expect(deckInfo([1, 2, 2, 0, 0], null, tables)).toMatchObject({ bonuses: ['攻擊 2 張：魔法攻擊力增加50'], open: true });
    });
});

describe('cardGroups', () => {
    it('lists the cards outside the deck by type, those without one last', () => {
        const levels = [3, 4, 0, 0, 0, 0, 6];
        expect(cardGroups([2, 0, 0, 0, 0], levels, tables)).toEqual([
            { type: 1, name: '攻擊', cards: [{ id: 1, name: '力量', level: 3 }] },
            { type: 2, name: '支援', cards: [{ id: 7, name: '節制', level: 6 }] },
            { type: null, name: '', cards: [3, 4, 5, 6].map(id => ({ id, name: `#${id}`, level: 0 })) },
        ]);
    });
    it('is one list without the tables', () => {
        expect(cardGroups(null, [1, 2], NO_EXTRA)).toEqual([{ type: null, name: '', cards: [{ id: 1, name: '#1', level: 1 }, { id: 2, name: '#2', level: 2 }] }]);
    });
});

describe('traitIcon', () => {
    const specialization = Array.from({ length: 19 }, (_, i) => ({ skill_id: 58000 + i, category: i % 3 + 1 }));
    const icons = (rows: typeof specialization) => [58000, 58002, 58003, 58004, 58005, 58015, 58017, 58018, 58200]
        .map(id => traitIcon(id, { ...NO_EXTRA, specialization: rows }));
    const skill = (id: number) => ({ kind: 'skill', id });
    it('is the skill icon, and the card where several traits share a padlock', () => {
        const card = (id: number, category: number) => ({ kind: 'trait_card', id, category });
        expect(icons(specialization)).toEqual([skill(58000), card(58002, 3), card(58003, 1), card(58004, 2), skill(58005), card(58015, 1), card(58017, 3), skill(58018), skill(58200)]);
    });
    it('is nothing instead of the padlock without the table', () => {
        expect(icons([])).toEqual([skill(58000), null, null, null, skill(58005), null, null, skill(58018), skill(58200)]);
    });
});

describe('traitRows', () => {
    it('takes the combat traits among the skills, by id', () => {
        expect(traitRows({ 58200: 1, 57999: 5, 58000: 10, 58019: 1, 58018: 2 }, { 58000: '堅定意志' }, NO_EXTRA))
            .toEqual([{ id: 58000, icon: { kind: 'skill', id: 58000 }, name: '堅定意志', rank: 10 }, { id: 58018, icon: { kind: 'skill', id: 58018 }, name: '#58018', rank: 2 }, { id: 58200, icon: { kind: 'skill', id: 58200 }, name: '#58200', rank: 1 }]);
    });
});

describe('dollRows', () => {
    const names = { 5: '丙&&丁娃娃背包 5', 6: '乙娃娃背包 6', 7: '甲娃娃背包 7' };
    it('has a row for each bag, those out first, then by name', () => {
        const row = (name: string, out: boolean) => ({ name, out });
        expect(dollRows({ owned: [5, 6, 6, 9], active: [6] }, names))
            .toEqual([row('乙娃娃背包', true), row('#9', false), row('乙娃娃背包', false), row('丙&丁娃娃背包', false)]);
    });
    it('marks none when it is not known which are out', () => {
        expect(dollRows({ owned: [6, 7], active: null }, names).map(r => r.out)).toEqual([false, false]);
    });
});

describe('petRows', () => {
    it('has a row for each pet, by cumulated level, current level and name', () => {
        const names = { 5: '小羊 5', 6: '小羊 6', 7: '掃把 7' };
        const pets = [
            { race: 9 }, { race: 7, level: 1, cumulatedLevel: 0 }, { race: 5, level: 44, cumulatedLevel: 20000 }, { race: 8, level: 3 },
            { race: 6, level: 200, cumulatedLevel: 0 }, { race: 7, level: 150, cumulatedLevel: 50 }, { race: 5, level: 1, cumulatedLevel: 0 },
        ];
        const row = (name: string, level: number | null, total: number | null) => ({ name, level, total });
        expect(petRows(pets, names)).toEqual([
            row('小羊', 44, 20044), row('小羊', 200, 200), row('掃把', 150, 200), row('小羊', 1, 1), row('掃把', 1, 1), row('#8', 3, null), row('#9', null, null),
        ]);
    });
    it('shows the cumulated level as the character window does', () => {
        expect(shownCumulatedLevel({ race: 1, level: 44, cumulatedLevel: 20000 })).toBe(20044);
        expect(shownCumulatedLevel({ race: 1, level: 44 })).toBeNull();
        expect(shownCumulatedLevel({ race: 1, cumulatedLevel: 3 })).toBeNull();
    });
});
