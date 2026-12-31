import { describe, it, expect } from 'vitest';
import type { AlertRule } from '@/lib/overlaySettings';
import { ICON_SIZE_PX } from '@/lib/overlaySections';
import { searchPicks } from './pickerItems';
import { addedCond, defaultSentence, editedCond, kindPatch, placeholders, removedCond } from './ruleEdit';
import { parseTimes, ruleSummary } from './ruleSummary';
import { pickSize, sizeOptions, sizePx, typedSize } from './sizeChoices';

const prelude: AlertRule = {
    id: 'a', enabled: true, kind: 'countdown', target: 'self', ccId: 680, times: [25, 15, 5], every: 30,
    conds: [{ mode: 'absent', ccId: 1234 }], join: 'and', text: true, textMessage: '', voice: true, voiceMessage: '', textKeep: 5, loud: false,
    dismiss: { condFails: false, ccEnds: false, replaced: false }, dungeonOnly: true, sound: '',
};
const periodic: AlertRule = { ...prelude, kind: 'periodic', ccId: 0, times: [] };

describe('ruleSummary', () => {
    const NAMES: Record<number, string> = { 680: '戰場的序曲', 1234: '圖安之魂', 516: '覺醒' };
    const nameOf = (id: number) => NAMES[id] ?? `CC ${id}`;
    it('matches the spec example', () => {
        expect(ruleSummary(prelude, nameOf)).toBe('自身 戰場的序曲 剩 25／15／5 秒，沒有 圖安之魂 時：文字＋語音');
    });
    it('covers target labels, present condition and delivery', () => {
        expect(ruleSummary({ ...prelude, target: 'boss', conds: [], voice: false }, nameOf)).toBe('BOSS 戰場的序曲 剩 25／15／5 秒：文字');
        expect(ruleSummary({ ...prelude, target: 'party', conds: [{ mode: 'present', ccId: 516 }], text: false }, nameOf))
            .toBe('其他隊友 戰場的序曲 剩 25／15／5 秒，有 覺醒 時：語音');
        expect(ruleSummary({ ...prelude, target: 'all', conds: [{ mode: 'present', ccId: 516 }], text: false }, nameOf))
            .toBe('全隊 戰場的序曲 剩 25／15／5 秒，有 覺醒 時：語音');
        expect(ruleSummary({ ...prelude, conds: [], text: false, voice: false }, nameOf)).toBe('自身 戰場的序曲 剩 25／15／5 秒：不提醒');
    });
    it('joins several conditions with 且 or 或', () => {
        const conds = [{ mode: 'absent' as const, ccId: 1234 }, { mode: 'present' as const, ccId: 516 }];
        expect(ruleSummary({ ...prelude, target: 'all', conds, voice: false }, nameOf))
            .toBe('全隊 戰場的序曲 剩 25／15／5 秒，沒有 圖安之魂 且 有 覺醒 時：文字');
        expect(ruleSummary({ ...prelude, conds, join: 'or', text: false }, nameOf))
            .toBe('自身 戰場的序曲 剩 25／15／5 秒，沒有 圖安之魂 或 有 覺醒 時：語音');
    });
    it('describes an appear rule and a loud text', () => {
        const appear = { ...prelude, kind: 'appear' as const, ccId: 516, times: [], conds: [], loud: true };
        expect(ruleSummary(appear, nameOf)).toBe('自身 覺醒 出現時：文字＋語音（醒目）');
        expect(ruleSummary({ ...appear, text: false, voice: false }, nameOf)).toBe('自身 覺醒 出現時：不提醒');
    });
    it('describes a periodic rule', () => {
        const periodic = { ...prelude, kind: 'periodic' as const, ccId: 0, times: [], every: 30, voice: false };
        expect(ruleSummary({ ...periodic, conds: [{ mode: 'absent', ccId: 1234 }, { mode: 'absent', ccId: 516 }], join: 'or' }, nameOf))
            .toBe('自身 每 30 秒，沒有 圖安之魂 或 沒有 覺醒 時：文字');
        expect(ruleSummary({ ...periodic, conds: [], every: 5 }, nameOf)).toBe('自身 每 5 秒：文字');
        expect(ruleSummary({ ...periodic, conds: [], text: false }, nameOf)).toBe('自身 每 30 秒：不提醒');
    });
    it('parseTimes dedups and sorts descending', () => {
        expect(parseTimes('5, 25,15, 15')).toEqual([25, 15, 5]);
        expect(parseTimes('abc, 0, -3')).toEqual([]);
    });
});

describe('editing a rule', () => {
    it('switching the kind gives the matching shape', () => {
        expect(kindPatch(prelude, 'periodic')).toEqual({ kind: 'periodic', ccId: 0, times: [] });
        expect(kindPatch(prelude, 'appear')).toEqual({ kind: 'appear', ccId: 680, times: [] });
        expect(kindPatch(periodic, 'countdown')).toEqual({ kind: 'countdown', ccId: 680, times: [10] });
        expect(kindPatch(prelude, 'countdown').times).toEqual([25, 15, 5]);
    });

    it('a new condition starts from the rule cc, or a default one', () => {
        // The added condition holds as it is: the watched CC is on, a periodic check asks for absence.
        expect(addedCond({ ...prelude, ccId: 516, conds: [] })).toEqual([{ mode: 'present', ccId: 516 }]);
        expect(addedCond({ ...prelude, kind: 'appear', ccId: 516, conds: [] })).toEqual([{ mode: 'present', ccId: 516 }]);
        expect(addedCond({ ...periodic, conds: [] })).toEqual([{ mode: 'absent', ccId: 680 }]);
    });

    it('edits and removes one condition', () => {
        const two: AlertRule = { ...prelude, conds: [{ mode: 'absent', ccId: 680 }, { mode: 'absent', ccId: 516 }] };
        expect(editedCond(two, 1, { mode: 'present' })).toEqual([{ mode: 'absent', ccId: 680 }, { mode: 'present', ccId: 516 }]);
        expect(removedCond(two, 0)).toEqual([{ mode: 'absent', ccId: 516 }]);
    });

    it('each kind has its own default sentence and hint', () => {
        const all = [prelude, { ...prelude, kind: 'appear' as const }, periodic];
        expect(all.map(defaultSentence)).toEqual(['{名字} {CC} 剩 {秒} 秒', '{名字} {CC}', '{名字} 條件成立']);
        expect(all.map(placeholders)).toEqual(['{名字}、{CC}、{秒}', '{名字}、{CC}', '{名字}']);
    });
});

describe('size choices', () => {
    it('offers 特大 only when the presets have it', () => {
        expect(sizeOptions(ICON_SIZE_PX).map(o => o.label)).toEqual(['小', '中', '大', '特大', '自訂']);
        expect(sizeOptions({ s: 1, m: 2, l: 3 }).map(o => o.label)).toEqual(['小', '中', '大', '自訂']);
    });

    it('a preset shows its px; 自訂 starts from it', () => {
        expect(sizePx({ size: 'xl', px: 52 }, ICON_SIZE_PX)).toBe(56);
        expect(pickSize({ size: 'm', px: 52 }, 'c', ICON_SIZE_PX)).toEqual({ size: 'c', px: 36 });
        expect(pickSize({ size: 'c', px: 52 }, 's', ICON_SIZE_PX)).toEqual({ size: 's', px: 52 });
    });

    it('a typed size is clamped, junk is refused', () => {
        expect(['200', '3', '40.4'].map(r => typedSize(r, 16, 96)?.px)).toEqual([96, 16, 40]);
        expect(['', ' ', 'abc'].map(r => typedSize(r, 16, 96))).toEqual([null, null, null]);
    });
});

describe('searchPicks', () => {
    it('matches parts of the name or the id', () => {
        const items = [{ id: 1164, name: '減少防禦/保護' }, { id: 1165, name: '減少魔法防禦' }, { id: 2116, name: '其他' }, { id: 680, name: '戰場的序曲' }];
        const found = (q: string) => searchPicks(items, q).map(i => i.id);
        expect(found('116')).toEqual([1164, 1165, 2116]);
        expect(found(' 防禦 ')).toEqual([1164, 1165]);
        expect(found('')).toHaveLength(4);
    });
});
