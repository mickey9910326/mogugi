import { describe, expect, it, vi } from 'vitest';
import { createVoiceClips, voiceTexts, type VoiceNames } from './voiceClips';
import { GROUP_NAMES } from '@/lib/partyNotices';
import { pickedVoice, type AlertRule } from '@/lib/overlaySettings';
import { testSettings } from './testSupport';
import { defaultCooldownItem, BALL_ITEM, emptyNotice, FAITH_ITEM, type CcItem } from '@/lib/overlaySections';

const names: VoiceNames = { own: '我', mates: ['甲', '乙'], ccNameOf: id => `狀態${id}`, itemNameOf: it => `狀態${it.id}`, skillNameOf: id => `技能${id}` };
const textsOf = (s: ReturnType<typeof testSettings>) => voiceTexts(s, names).map(x => x.text);
const quiet = () => {
    const s = testSettings();
    for (const sec of ['ccBoss', 'ccSelf', 'ccParty', 'misc'] as const) s[sec].items = [];
    s.mechanics.safeRoom.voice = false;
    s.mechanics.faith.voice = false;
    return s;
};
const spoken = (o: Partial<CcItem> = {}): CcItem => ({
    ...testSettings().ccSelf.items[0], id: 7, ids: [7], enabled: true, label: '',
    notices: { appear: { ...emptyNotice(), voice: true } }, ...o,
});
const rule = (o: Partial<AlertRule>): AlertRule => ({
    id: 'r', enabled: true, kind: 'countdown', target: 'self', ccId: 9, times: [30, 10], every: 1, conds: [], join: 'and', text: true, textMessage: '',
    voice: true, voiceMessage: '', textKeep: 5, loud: false, dismiss: { condFails: false, ccEnds: false, replaced: false }, dungeonOnly: true, sound: '', ...o,
});

describe('voiceTexts', () => {
    it('counts a mechanic down by its own setting, and 信念 only while its item is on', () => {
        const s = quiet();
        s.mechanics.safeRoom = { ...s.mechanics.safeRoom, voice: true, lead: 2 };
        s.mechanics.faith.voice = true;
        expect(textsOf(s)).toEqual(['安全屋 2 秒', '安全屋 1 秒']);
        s.misc.items = [spoken({ id: FAITH_ITEM, ids: [FAITH_ITEM], notices: undefined })];
        expect(textsOf(s)).toContain('信念 10 秒');
    });

    it('has the seconds of the first safe room too when told earlier than it can be', () => {
        const s = quiet();
        s.mechanics.safeRoom = { ...s.mechanics.safeRoom, voice: true, lead: 10 };
        expect(textsOf(s)).toEqual(['安全屋 10 秒', '安全屋 9 秒', '安全屋 8 秒', '安全屋 7 秒']);
    });

    it('has each length of a ball, and each count of hits when they are told', () => {
        const s = quiet();
        const on = { ...emptyNotice(), voice: true };
        s.misc.items = [spoken({ id: BALL_ITEM, ids: [BALL_ITEM], warnSec: 5, notices: { appear: on, warn: on } })];
        expect(textsOf(s)).toEqual(['籠罩出現 20 秒', '籠罩出現 15 秒', '籠罩剩 5 秒']);
        s.misc.items[0].notices = { warn: { ...on, voiceMessage: '{次數} 下' } };
        expect(textsOf(s)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `${n} 下`));
    });

    it('with 自身 CC merged, has the own name for 隊伍 CC and nothing of 自身 CC', () => {
        const s = quiet();
        s.ccSelf.items = [spoken()];
        s.ccParty.items = [spoken()];
        s.voice.ai.names = true;
        const groups = ['全隊', '兩人', '三人', '四人', '五人', '六人', '七人'].map(x => `${x} 狀態7`);
        expect(textsOf(s)).toEqual(['狀態7', ...groups, '甲 狀態7', '乙 狀態7']);
        s.ccParty.withSelf = true;
        expect(textsOf(s)).toEqual([...groups, '我 狀態7', '甲 狀態7', '乙 狀態7']);
        s.ccParty.items[0].notices!.appear!.voiceMessage = '補歌';
        expect(textsOf(s)).toEqual(['補歌']);
    });

    it('has every number of a countdown', () => {
        const s = quiet();
        s.misc.items = [spoken({ id: BALL_ITEM, ids: [BALL_ITEM], warnSec: 4, count: true, notices: { warn: { ...emptyNotice(), voice: true } } })];
        expect(textsOf(s)).toEqual(['籠罩 四', '三', '二', '一']);
    });

    it('makes the own name by itself along with the others', () => {
        const s = quiet();
        s.mechanics.safeRoom.sayName = true;
        expect(voiceTexts(s, names)).toMatchObject([{ text: '我', auto: false }]);
        s.voice.ai.names = true;
        expect(voiceTexts(s, names)).toMatchObject(['我', '甲', '乙'].map(text => ({ text, auto: true })));
    });

    it('tells each player whose cooldown is done, a mate by name', () => {
        const s = quiet();
        s.cooldown.items = [{ ...defaultCooldownItem(5), ready: { ...emptyNotice(), voice: true } }];
        s.voice.ai.names = true;
        expect(textsOf(s)).toEqual(['技能5 好了', '甲 技能5 好了', '乙 技能5 好了']);
        s.cooldown.items[0].who = 'self';
        expect(textsOf(s)).toEqual(['技能5 好了']);
    });

    it('makes the same words once for each speed', () => {
        const s = quiet();
        s.rules = [rule({ id: 'a', times: [5] }), rule({ id: 'b', times: [5] }), rule({ id: 'c', times: [5] })];
        s.voice.own = { b: { rate: 1.5 }, c: { volume: 10 } };
        expect(voiceTexts(s, names).map(x => x.rate)).toEqual([undefined, 1.5]);
    });

    it('makes the names of teammates last, and only when wanted', () => {
        const s = quiet();
        s.ccParty.items = [spoken()];
        s.ccSelf.items = [spoken({ id: 8, ids: [8] })];
        const groups = GROUP_NAMES.map(x => `${x} 狀態7`);
        expect(textsOf(s)).toEqual(['狀態8', ...groups]);
        s.voice.ai.names = true;
        expect(textsOf(s)).toEqual(['狀態8', ...groups, '甲 狀態7', '乙 狀態7']);
    });

    it('leaves out what does not speak or plays a file of its own', () => {
        const s = quiet();
        s.ccSelf.items = [spoken({ enabled: false }), spoken({ notices: { appear: { ...emptyNotice(), voice: true, sound: 'a.wav' } } })];
        s.rules = [rule({ enabled: false }), rule({ voice: false }), rule({ sound: 'a.wav' })];
        expect(textsOf(s)).toEqual([]);
    });

    it('fills the rules with each time; a boss is 目標 unless the player asks for its name', () => {
        const s = quiet();
        s.rules = [rule({}), rule({ target: 'boss', times: [5] }), rule({ target: 'boss', voiceMessage: '{名字} {秒}' })];
        expect(textsOf(s)).toEqual(['我 狀態9 剩 30 秒', '我 狀態9 剩 10 秒', '目標 狀態9 剩 5 秒']);
    });
});

describe('createVoiceClips', () => {
    const voice = (on: boolean) => { const v = testSettings().voice; v.ai.on = on; return v; };

    it('asks until every sentence has its file, then only after a change', async () => {
        const prepare = vi.fn().mockResolvedValueOnce({ clips: [{ file: 'a.wav' }], left: 1, ready: true })
            .mockResolvedValue({ clips: [{ file: 'a.wav' }, { file: 'b.wav' }], left: 0, ready: true });
        const c = createVoiceClips(prepare);
        await c.update(voice(true), () => [{ text: '一' }, { text: '二', auto: true }], false, 0);
        expect([c.of('一'), c.of('二')]).toEqual(['a.wav', undefined]);
        await c.update(voice(true), () => [{ text: '一' }, { text: '二', auto: true }], false, 1000);
        expect(prepare).toHaveBeenCalledTimes(1);
        await c.update(voice(true), () => [{ text: '一' }, { text: '二', auto: true }], false, 2000);
        await c.update(voice(true), () => [{ text: '一' }, { text: '二', auto: true }], false, 4000);
        expect(prepare).toHaveBeenCalledTimes(2);
        expect(c.of('二')).toBe('b.wav');
        // A fight is told at once.
        await c.update(voice(true), () => [{ text: '一' }, { text: '二', auto: true }], true, 4100);
        expect(prepare.mock.lastCall?.[3]).toBe(true);
    });

    it('asks again now and then after a failure, as the player may generate anew', async () => {
        const prepare = vi.fn().mockResolvedValueOnce({ clips: [{ file: '' }], left: 0, ready: true })
            .mockResolvedValue({ clips: [{ file: 'a.wav' }], left: 0, ready: true });
        const c = createVoiceClips(prepare);
        for (const at of [0, 3000, 9000]) await c.update(voice(true), () => [{ text: '一' }], false, at);
        expect(prepare).toHaveBeenCalledTimes(1);
        for (const at of [10_000, 30_000]) await c.update(voice(true), () => [{ text: '一' }], false, at);
        expect([prepare.mock.calls.length, c.of('一')]).toEqual([2, 'a.wav']);
    });

    it('leaves a sentence for Windows at that', async () => {
        const prepare = vi.fn().mockResolvedValue({ clips: [{ file: '', windows: true }], left: 0, ready: true });
        const c = createVoiceClips(prepare);
        for (const at of [0, 30_000]) await c.update(voice(true), () => [{ text: 'Abc' }], false, at);
        expect(prepare).toHaveBeenCalledTimes(1);
    });

    it('keeps to the voice the player generated, in which names are made by themselves', async () => {
        const prepare = vi.fn().mockResolvedValue({ clips: [], left: 1, ready: true });
        const c = createVoiceClips(prepare);
        const v = voice(true);
        const texts = () => [{ text: '一' }, { text: '甲', auto: true }];
        await c.update(v, texts, false, 0);
        expect(prepare.mock.lastCall?.[2]).toMatchObject([{ auto: false }, { auto: false }]);
        v.ai.made = pickedVoice(v);
        await c.update(v, texts, false, 2000);
        expect(prepare.mock.lastCall?.[2]).toMatchObject([{ auto: false }, { text: '甲', auto: true }]);
        v.ai.pitch = 10;
        await c.update(v, texts, false, 4000);
        expect(prepare.mock.lastCall?.[1].pitch).toBe(0);
    });

    it('never bothers the backend while off, and stops it once turned off', async () => {
        const prepare = vi.fn().mockResolvedValue({ clips: [{ file: 'a.wav' }], left: 0, ready: true });
        const c = createVoiceClips(prepare);
        await c.update(voice(false), () => [{ text: '一' }], false, 0);
        expect(prepare).not.toHaveBeenCalled();
        await c.update(voice(true), () => [{ text: '一' }], false, 0);
        prepare.mockResolvedValue({ clips: [], left: 0, ready: true });
        await c.update(voice(false), () => [{ text: '一' }], false, 3000);
        expect(prepare.mock.lastCall?.[2]).toEqual([]);
        expect(c.of('一')).toBeUndefined();
        await c.update(voice(false), () => [{ text: '一' }], false, 6000);
        expect(prepare).toHaveBeenCalledTimes(2);
    });

    it('speaks with Windows after a failure and tries again later', async () => {
        const prepare = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue({ clips: [{ file: 'a.wav' }], left: 0, ready: true });
        const c = createVoiceClips(prepare);
        await c.update(voice(true), () => [{ text: '一' }], false, 0);
        await c.update(voice(true), () => [{ text: '一' }], false, 5000);
        expect([prepare.mock.calls.length, c.of('一')]).toEqual([1, undefined]);
        await c.update(voice(true), () => [{ text: '一' }], false, 10_000);
        expect(c.of('一')).toBe('a.wav');
    });
});
