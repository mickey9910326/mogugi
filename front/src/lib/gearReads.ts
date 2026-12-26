// gearReads.ts — which records of the character were read, for the steps of the equipment tab (pure; no Vue).
import type { ownerReads, readState } from '@/protocols';
import { codeSets, petsFit, type GearInput } from './gearCode';
import { unreadSources } from './gearModel';
import { PETS_MAX } from '@/vendor/gear/keys.js';

export type ReadItemId = 'character' | 'extraSets' | 'ticks' | 'circles' | 'charts' | 'cards' | 'pets' | 'dolls' | 'farm';

export interface ReadItem {
    id: ReadItemId;
    label: string;
    /** none = read, and the character has nothing; failed = this version cannot read it, so trying again is no use. */
    state: 'read' | 'none' | 'missing' | 'failed';
    /** What the player does to have it read. */
    method: string;
    /** When the record in use came; empty when there is none, or when it is not known. */
    time: string;
    note: string;
    /** What the code and the stats go without, by name. */
    lacking: string[];
    /** Read by an earlier run of mogugi. */
    saved?: boolean;
}

type Input = Pick<GearInput, 'profile' | 'totems' | 'magicCircles' | 'farm' | 'conditions' | 'extraSets' | 'astrology' | 'pets' | 'dolls'> & { reads: ownerReads | null };

export const UNREADABLE = '這一版 mogugi 讀不到';

function timeText(at: number): string {
    const d = new Date(at * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const METHOD: Record<ReadItemId, string> = {
    character: '登入或換頻', extraSets: '登入或換頻', ticks: '重開遊戲登入', circles: '重開遊戲登入',
    charts: '登入或換頻', cards: '登入或換頻', pets: '登入遊戲', dolls: '登入或換頻', farm: '進自己的農場',
};

/** Records of older versions have the data without the states. */
const orData = (state: readState | null | undefined, data: unknown, at = 0): readState | null => state ?? (data ? { at } : null);

/** The game sends these only at a login or in the farm, so an older one stays in use when the new one is unreadable. */
const KEPT = new Set<ReadItemId>(['ticks', 'circles', 'pets', 'farm']);

export function readItems(i: Input): ReadItem[] {
    const { reads, extraSets, magicCircles, farm, astrology, pets, dolls } = i;
    const item = (id: ReadItemId, label: string, state: readState | null, none = ''): ReadItem => {
        const base = { id, label, method: METHOD[id], time: '', lacking: [] };
        if (!state) return { ...base, state: 'missing', note: '還沒讀到', lacking: [label] };
        const time = state.at ? timeText(state.at) : '';
        if (state.failed && KEPT.has(id) && time) return { ...base, state: 'failed', time, note: `${UNREADABLE}新的紀錄，先用這份` };
        if (state.failed) return { ...base, state: 'failed', note: UNREADABLE, lacking: [label] };
        const note = [state.saved && '上次的紀錄', none].filter(Boolean).join('，');
        return { ...base, state: none ? 'none' : 'read', time, note, ...(state.saved && { saved: true }) };
    };

    let character = item('character', '角色與裝備', orData(reads?.character, i.profile));
    const unread = unreadSources(i);
    if (character.state === 'read' && unread.length) {
        character = { ...character, state: 'failed', note: `${UNREADABLE}：${unread.join('、')}`, lacking: unread };
    }

    const noSets = codeSets(extraSets).length ? '' : '沒有內容';
    let sets = item('extraSets', '額外裝備欄', orData(reads?.extraSets, extraSets), noSets);
    if (sets.state === 'failed' && !noSets) sets = { ...sets, note: `${UNREADABLE}使用中的組別`, lacking: ['額外裝備欄使用中的組別'] };

    const anyTicks = extraSets?.sets.some(s => s.swap !== undefined);
    const ticks = sets.state === 'none'
        ? item('ticks', '額外裝備欄設定', { at: 0 }, '不需要')
        : item('ticks', '額外裝備欄設定', orData(reads?.ticks, anyTicks), anyTicks ? '' : '沒有設定');

    const anyCircle = magicCircles?.sets.some(set => set.some(c => c));
    const circles = item('circles', '魔法陣', orData(reads?.circles, magicCircles, magicCircles?.at), anyCircle ? '' : '沒有設定');

    const charts = item('charts', '星盤', orData(reads?.charts, astrology?.charts), astrology?.charts?.some(c => c) ? '' : '沒有星盤');
    const cards = item('cards', '星盤卡牌', orData(reads?.cards, astrology?.deck), astrology?.deck && !astrology.deck.some(c => c) ? '沒有放卡片' : '');
    let petItem = item('pets', '寵物列表', orData(reads?.pets, pets), pets?.length ? '' : '沒有寵物');
    if (pets && !petsFit(pets)) {
        const note = [petItem.note, `超過 ${PETS_MAX} 隻，不會放進代碼`].filter(Boolean).join('，');
        petItem = { ...petItem, note, lacking: [`寵物列表（超過 ${PETS_MAX} 隻）`] };
    }

    let dollItem = item('dolls', '娃娃包', orData(reads?.dolls, dolls), dolls?.owned.length ? '' : '沒有娃娃包');
    if (dolls && dollItem.state === 'read') {
        const note = [!dolls.active && '看不出召喚中的是哪個', !reads?.replay && '娃娃包放好後換頻道，重新召喚再複製代碼'];
        dollItem = { ...dollItem, note: note.filter(Boolean).join('，') };
    }

    let farmItem = item('farm', '農場物品', orData(reads?.farm, farm?.recorded, farm?.at), farm?.items.length ? '' : '沒有物品');
    if (!reads?.replay && (farmItem.state === 'read' || farmItem.state === 'none')) {
        farmItem = { ...farmItem, note: [farmItem.note, '改過擺設要再進一次農場'].filter(Boolean).join('，') };
    }
    return [character, sets, ticks, circles, charts, cards, petItem, dollItem, farmItem];
}
