import { describe, expect, it, vi } from 'vitest';
import { NO_EXTRA, chartRows, deckInfo, loadExtraTables, petRows, shownCumulatedLevel, traitRows, type ExtraTables } from './extraInfo';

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
            { skill: 27200, name: '鐮刀斬擊', effects: [{ name: '暴擊', text: '一般' }] },
            { skill: 27210, name: '#27210', effects: [{ name: '#9', text: '' }] },
        ]);
    });
});

describe('deckInfo', () => {
    it('fills the numbers of the level in, and a question mark without one', () => {
        const levels = Array(22).fill(5);
        expect(deckInfo([1, 0, 9, 0, 0], levels, tables).cards).toEqual([
            { id: 1, name: '力量', type: '攻擊', level: 5, text: '傷害增加15.5%' }, null, { id: 9, name: '#9', type: '', level: 5, text: '' }, null, null,
        ]);
        expect(deckInfo([1, 0, 0, 0, 0], null, tables).cards[0]).toMatchObject({ level: null, text: '傷害增加?%' });
    });
    it('counts a card that is there twice only as open', () => {
        expect(deckInfo([1, 2, 7, 0, 0], null, tables)).toMatchObject({ bonuses: ['攻擊 2 張：魔法攻擊力增加50'], open: false });
        expect(deckInfo([1, 1, 0, 0, 0], null, tables)).toMatchObject({ bonuses: [], open: true });
        expect(deckInfo([1, 2, 2, 0, 0], null, tables)).toMatchObject({ bonuses: ['攻擊 2 張：魔法攻擊力增加50'], open: true });
    });
});

describe('traitRows', () => {
    it('takes the combat traits among the skills, by id', () => {
        expect(traitRows({ 58200: 1, 57999: 5, 58000: 10, 58019: 1, 58018: 2 }, { 58000: '堅定意志' }))
            .toEqual([{ id: 58000, name: '堅定意志', rank: 10 }, { id: 58018, name: '#58018', rank: 2 }, { id: 58200, name: '#58200', rank: 1 }]);
    });
});

describe('petRows', () => {
    it('groups the kinds by name, the highest level first', () => {
        const names = { 5: '小羊 5', 6: '小羊 6', 7: '掃把 7' };
        const pets = [{ race: 7, level: 1, cumulatedLevel: 0 }, { race: 5, level: 44, cumulatedLevel: 20000 }, { race: 9 }, { race: 6, level: 200, cumulatedLevel: 0 }];
        expect(petRows(pets, names)).toEqual([
            { name: '掃把', count: 1, levels: ['Lv.1（累積 1）'] },
            { name: '小羊', count: 2, levels: ['Lv.200（累積 200）', 'Lv.44（累積 20044）'] },
            { name: '#9', count: 1, levels: [] },
        ]);
    });
    it('shows the cumulated level as the character window does', () => {
        expect(shownCumulatedLevel({ race: 1, level: 44, cumulatedLevel: 20000 })).toBe(20044);
        expect(shownCumulatedLevel({ race: 1, level: 44 })).toBeNull();
        expect(shownCumulatedLevel({ race: 1, cumulatedLevel: 3 })).toBeNull();
    });
});
