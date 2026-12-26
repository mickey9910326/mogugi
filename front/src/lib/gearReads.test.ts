import { describe, it, expect } from 'vitest';
import type { ownerExtraSets, ownerProfile, ownerReads } from '@/protocols';
import { readItems, type ReadItemId } from './gearReads';

const profile = {
    titles: { titleId: 0, optionTitleId: 0 }, talent: { grandmasterTalentId: 255, ownedTitleIds: [] },
    multiClass: { currentClassId: 0, classes: [] }, ogham: [], skillRanks: {}, egoWeapons: [], blessing: 0,
} as unknown as ownerProfile;
const at = new Date(2026, 11, 24, 16, 6).getTime() / 1000;
const sets = (swap?: number): ownerExtraSets => ({ active: -1, sets: [{ index: 0, items: [{ slot: 5, eid: 'x', item: { id: 1 } as never }], ...(swap !== undefined && { swap }) }] });
const reads = (over: Partial<ownerReads> = {}): ownerReads =>
    ({ replay: false, character: { at }, extraSets: { at }, ticks: { at }, circles: { at }, farm: { at }, charts: { at }, cards: { at }, pets: { at }, ...over });
const base = {
    profile, totems: [], conditions: [], extraSets: sets(1), reads: reads(),
    magicCircles: { at, sets: [[{ ability: 0, level: 0 }, null, null]] },
    farm: { recorded: true, count: 1, at, items: [{ facilityId: 1, metadata: '' }] },
    astrology: { active: 0, charts: [[[1]], null, null, null], deck: [3, 0, 0, 0, 0], cardLevels: null }, pets: [{ race: 1 }],
};
type Input = Parameters<typeof readItems>[0];
const one = (id: ReadItemId, over: Partial<Input> = {}) => {
    const { state, time, note, lacking } = readItems({ ...base, ...over }).find(i => i.id === id)!;
    return [state, time, note, ...lacking];
};
const FAILED = '這一版 mogugi 讀不到';
const AT = '12/24 16:06';

describe('readItems', () => {
    it('tells when each was read', () => {
        for (const id of ['character', 'extraSets', 'ticks', 'circles', 'charts', 'cards', 'pets', 'farm'] as const) {
            expect(one(id)).toEqual(['read', AT, '']);
        }
    });
    it('tells read and none from not read', () => {
        const empty: ownerExtraSets = { active: -1, sets: [{ index: 0, items: [], swap: 511 }] };
        expect(one('extraSets', { extraSets: empty })).toEqual(['none', AT, '沒有內容']);
        expect(one('ticks', { extraSets: empty, reads: reads({ ticks: null }) })).toEqual(['none', '', '不需要']);
        expect(one('ticks', { extraSets: sets() })).toEqual(['none', AT, '沒有設定']);
        expect(one('circles', { magicCircles: { at, sets: [[null, null, null]] } })).toEqual(['none', AT, '沒有設定']);
        expect(one('farm', { farm: { recorded: true, count: 0, at, items: [] } })).toEqual(['none', AT, '沒有物品']);
        const empty2 = { active: 0, charts: [null, null, null, null], deck: [0, 0, 0, 0, 0], cardLevels: null };
        expect(one('charts', { astrology: empty2 })).toEqual(['none', AT, '沒有星盤']);
        expect(one('cards', { astrology: empty2 })).toEqual(['none', AT, '沒有放卡片']);
        expect(one('pets', { pets: [] })).toEqual(['none', AT, '沒有寵物']);
        // No totems and no stardust ask for nothing.
        expect(one('character', { profile: { ...profile, stardust: { grade: 0, levels: [], shapes: [] } } as never })[0]).toBe('read');
    });
    it('tells how each is read', () => {
        expect(readItems(base).map(i => `${i.id} ${i.method}`)).toEqual([
            'character 登入或換頻', 'extraSets 登入或換頻', 'ticks 重開遊戲登入', 'circles 重開遊戲登入',
            'charts 登入或換頻', 'cards 登入或換頻', 'pets 登入遊戲', 'farm 進自己的農場',
        ]);
    });
    it('names what this version cannot read', () => {
        expect(one('character', { reads: reads({ character: { at, failed: true } }) })).toEqual(['failed', '', FAILED, '角色與裝備']);
        expect(one('character', { profile: { ...profile, talent: null }, totems: null })).toEqual(['failed', AT, `${FAILED}：才能、圖騰`, '才能', '圖騰']);
        expect(one('extraSets', { reads: reads({ extraSets: { at, failed: true } }) })).toEqual(['failed', '', `${FAILED}使用中的組別`, '額外裝備欄使用中的組別']);
        expect(one('extraSets', { extraSets: { active: null, sets: [] }, reads: reads({ extraSets: { at, failed: true } }) })).toEqual(['failed', '', FAILED, '額外裝備欄']);
        expect(one('ticks', { extraSets: sets(), reads: reads({ ticks: { at: 0, failed: true } }) })).toEqual(['failed', '', FAILED, '額外裝備欄設定']);
        expect(one('circles', { magicCircles: null, reads: reads({ circles: { at: 0, failed: true } }) })).toEqual(['failed', '', FAILED, '魔法陣']);
        expect(one('charts', { astrology: null, reads: reads({ charts: { at, failed: true } }) })).toEqual(['failed', '', FAILED, '星盤']);
        expect(one('cards', { reads: reads({ cards: { at, failed: true } }) })).toEqual(['failed', '', FAILED, '星盤卡牌']);
        expect(one('farm', { farm: null, reads: reads({ farm: { at: 0, failed: true } }) })).toEqual(['failed', '', FAILED, '農場物品']);
    });
    it('keeps the record before one that this version cannot read', () => {
        for (const id of ['ticks', 'circles', 'pets', 'farm'] as const) {
            for (const saved of [undefined, true]) {
                expect(one(id, { reads: reads({ [id]: { at, failed: true, saved } }) })).toEqual(['failed', AT, `${FAILED}新的紀錄，先用這份`]);
            }
        }
    });
    it('tells what an earlier run has read', () => {
        const saved = { at, saved: true };
        for (const id of ['ticks', 'circles', 'pets', 'farm'] as const) {
            expect(one(id, { reads: reads({ [id]: saved }) })).toEqual(['read', AT, '上次的紀錄']);
        }
        expect(one('ticks', { extraSets: sets(), reads: reads({ ticks: saved }) })).toEqual(['none', AT, '上次的紀錄，沒有設定']);
    });
    it('does not count the pets as missing from the code: they are only in it when asked for', () => {
        const pets = readItems({ ...base, pets: null, reads: reads({ pets: null }) }).find(i => i.id === 'pets')!;
        expect(pets).toMatchObject({ state: 'missing', lacking: [], optional: true });
    });
    it('is all missing before a snapshot, and goes by the data without the states', () => {
        const nothing = { profile: null, totems: null, magicCircles: null, farm: null, conditions: null, extraSets: null, astrology: null, pets: null, reads: null };
        expect(readItems(nothing).map(i => i.state)).toEqual(Array(8).fill('missing'));
        expect(readItems({ ...base, reads: null }).map(i => i.time)).toEqual(['', '', '', AT, '', '', '', AT]);
    });
});
