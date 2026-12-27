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
    ({ replay: false, character: { at }, extraSets: { at }, ticks: { at }, circles: { at }, farm: { at }, charts: { at }, cards: { at }, pets: { at }, dolls: { at }, ...over });
const base = {
    profile, totems: [], conditions: [], extraSets: sets(1), reads: reads(),
    magicCircles: { at, sets: [[{ ability: 0, level: 0 }, null, null]] },
    farm: { recorded: true, count: 1, at, items: [{ facilityId: 1, metadata: '' }] },
    astrology: { active: 0, charts: [[[1]], null, null, null], deck: [3, 0, 0, 0, 0], cardLevels: null }, pets: [{ race: 1 }],
    dolls: { owned: [5], active: [] as number[] | null },
};
type Input = Parameters<typeof readItems>[0];
const one = (id: ReadItemId, over: Partial<Input> = {}) => {
    const { state, time, note, lacking } = readItems({ ...base, ...over }).find(i => i.id === id)!;
    return [state, time, note, ...lacking];
};
const FAILED = '這一版 mogugi 讀不到';
const AT = '12/24 16:06';
const FARM = '改過擺設要再進一次農場';
const DOLLS = '娃娃包放好後換頻道，重新召喚再複製代碼';

describe('readItems', () => {
    it('tells when each was read', () => {
        for (const id of ['character', 'extraSets', 'ticks', 'circles', 'charts', 'cards', 'pets'] as const) {
            expect(one(id)).toEqual(['read', AT, '']);
        }
    });
    it('tells read and none from not read', () => {
        const empty: ownerExtraSets = { active: -1, sets: [{ index: 0, items: [], swap: 511 }] };
        expect(one('extraSets', { extraSets: empty })).toEqual(['none', AT, '沒有內容']);
        expect(one('ticks', { extraSets: empty, reads: reads({ ticks: null }) })).toEqual(['none', '', '不需要']);
        expect(one('ticks', { extraSets: sets() })).toEqual(['none', AT, '沒有設定']);
        expect(one('circles', { magicCircles: { at, sets: [[null, null, null]] } })).toEqual(['none', AT, '沒有設定']);
        expect(one('farm', { farm: { recorded: true, count: 0, at, items: [] } })).toEqual(['none', AT, `沒有物品，${FARM}`]);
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
            'charts 登入或換頻', 'cards 登入或換頻', 'pets 登入遊戲', 'dolls 登入或換頻', 'farm 進自己的農場',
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
        for (const id of ['ticks', 'circles', 'pets'] as const) {
            expect(one(id, { reads: reads({ [id]: saved }) })).toEqual(['read', AT, '上次的紀錄']);
        }
        expect(one('ticks', { extraSets: sets(), reads: reads({ ticks: saved }) })).toEqual(['none', AT, '上次的紀錄，沒有設定']);
    });
    it('wants the pets like the rest, and tells when they are too many for the code', () => {
        expect(one('pets', { pets: null, reads: reads({ pets: null }) })).toEqual(['missing', '', '還沒讀到', '寵物列表']);
        expect(one('pets', { pets: Array(500).fill({ race: 1 }) })).toEqual(['read', AT, '']);
        const many = Array(501).fill({ race: 1 });
        expect(one('pets', { pets: many })).toEqual(['read', AT, '超過 500 隻，不會放進代碼', '寵物列表（超過 500 隻）']);
        expect(one('pets', { pets: many, reads: reads({ pets: { at, saved: true } }) })[2]).toBe('上次的紀錄，超過 500 隻，不會放進代碼');
    });
    it('lacks the doll bags only when they were not read', () => {
        expect(one('dolls', { dolls: null, reads: reads({ dolls: null }) })).toEqual(['missing', '', '還沒讀到', '娃娃包']);
        expect(one('dolls', { dolls: null, reads: reads({ dolls: { at, failed: true } }) })).toEqual(['failed', '', FAILED, '娃娃包']);
        expect(one('dolls', { dolls: { owned: [], active: [] } })).toEqual(['none', AT, '沒有娃娃包']);
        expect(one('dolls')).toEqual(['read', AT, DOLLS]);
        expect(one('dolls', { reads: reads({ replay: true }) })).toEqual(['read', AT, '']);
        const dolls = { owned: [5], active: null };
        expect(one('dolls', { dolls })).toEqual(['read', AT, `看不出召喚中的是哪個，${DOLLS}`]);
        expect(one('dolls', { dolls, reads: reads({ replay: true }) })).toEqual(['read', AT, '看不出召喚中的是哪個']);
    });
    it('tells to enter the farm again after a change, but not in a replay', () => {
        expect(one('farm')).toEqual(['read', AT, FARM]);
        expect(one('farm', { reads: reads({ farm: { at, saved: true } }) })).toEqual(['read', AT, `上次的紀錄，${FARM}`]);
        expect(one('farm', { reads: reads({ replay: true }) })).toEqual(['read', AT, '']);
    });
    it('is all missing before a snapshot, and goes by the data without the states', () => {
        const nothing = { profile: null, totems: null, magicCircles: null, farm: null, conditions: null, extraSets: null, astrology: null, pets: null, dolls: null, reads: null };
        expect(readItems(nothing).map(i => i.state)).toEqual(Array(9).fill('missing'));
        expect(readItems({ ...base, reads: null }).map(i => i.time)).toEqual(['', '', '', AT, '', '', '', '', AT]);
    });
});
