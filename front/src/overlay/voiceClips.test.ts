import { describe, expect, it, vi } from 'vitest';
import { createVoiceClips, voiceTexts, type VoiceNames } from './voiceClips';
import { defaultOverlaySettings, pickedVoice, type AlertRule } from '@/lib/overlaySettings';
import { emptyNotice, FAITH_ITEM, type CcItem } from '@/lib/overlaySections';

const names: VoiceNames = { own: '我', mates: ['甲', '乙'], ccNameOf: id => `狀態${id}`, itemNameOf: it => `狀態${it.id}` };
const quiet = () => {
    const s = defaultOverlaySettings();
    for (const sec of ['ccBoss', 'ccSelf', 'ccParty', 'misc'] as const) s[sec].items = [];
    s.mechanics.safeRoom.voice = false;
    s.mechanics.faith.voice = false;
    return s;
};
const spoken = (o: Partial<CcItem> = {}): CcItem => ({
    ...defaultOverlaySettings().ccSelf.items[0], id: 7, ids: [7], enabled: true, label: '',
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
        expect(voiceTexts(s, names).texts).toEqual(['安全屋 2 秒', '安全屋 1 秒']);
        s.misc.items = [spoken({ id: FAITH_ITEM, ids: [FAITH_ITEM], notices: undefined })];
        expect(voiceTexts(s, names).texts).toContain('信念 10 秒');
    });

    it('has the seconds of the first safe room too when told earlier than it can be', () => {
        const s = quiet();
        s.mechanics.safeRoom = { ...s.mechanics.safeRoom, voice: true, lead: 10 };
        expect(voiceTexts(s, names).texts).toEqual(['安全屋 10 秒', '安全屋 9 秒', '安全屋 8 秒', '安全屋 7 秒']);
    });

    it('makes the own name by itself along with the others', () => {
        const s = quiet();
        s.mechanics.safeRoom.sayName = true;
        expect(voiceTexts(s, names)).toEqual({ texts: ['我'], named: [] });
        s.voice.ai.names = true;
        expect(voiceTexts(s, names)).toEqual({ texts: ['我', '甲', '乙'], named: ['我', '甲', '乙'] });
    });

    it('makes the names of teammates last, and only when wanted', () => {
        const s = quiet();
        s.ccParty.items = [spoken()];
        s.ccSelf.items = [spoken({ id: 8, ids: [8] })];
        expect(voiceTexts(s, names).texts).toEqual(['狀態8']);
        s.voice.ai.names = true;
        expect(voiceTexts(s, names).texts).toEqual(['狀態8', '甲 狀態7', '乙 狀態7']);
    });

    it('leaves out what does not speak or plays a file of its own', () => {
        const s = quiet();
        s.ccSelf.items = [spoken({ enabled: false }), spoken({ notices: { appear: { ...emptyNotice(), voice: true, sound: 'a.wav' } } })];
        s.rules = [rule({ enabled: false }), rule({ voice: false }), rule({ sound: 'a.wav' })];
        expect(voiceTexts(s, names).texts).toEqual([]);
    });

    it('fills the rules with each time; a boss is 目標 unless the player asks for its name', () => {
        const s = quiet();
        s.rules = [rule({}), rule({ target: 'boss', times: [5] }), rule({ target: 'boss', voiceMessage: '{名字} {秒}' })];
        expect(voiceTexts(s, names).texts).toEqual(['我 狀態9 剩 30 秒', '我 狀態9 剩 10 秒', '目標 狀態9 剩 5 秒']);
    });
});

describe('createVoiceClips', () => {
    const voice = (on: boolean) => { const v = defaultOverlaySettings().voice; v.ai.on = on; return v; };

    it('asks until every sentence has its file, then only after a change', async () => {
        const prepare = vi.fn().mockResolvedValueOnce({ clips: { 一: 'a.wav' }, left: 1, ready: true })
            .mockResolvedValue({ clips: { 一: 'a.wav', 二: 'b.wav' }, left: 0, ready: true });
        const c = createVoiceClips(prepare);
        await c.update(voice(true), () => ({ texts: ['一', '二'], named: ['二'] }), false, 0);
        expect([c.of('一'), c.of('二')]).toEqual(['a.wav', undefined]);
        await c.update(voice(true), () => ({ texts: ['一', '二'], named: ['二'] }), false, 1000);
        expect(prepare).toHaveBeenCalledTimes(1);
        await c.update(voice(true), () => ({ texts: ['一', '二'], named: ['二'] }), false, 2000);
        await c.update(voice(true), () => ({ texts: ['一', '二'], named: ['二'] }), false, 4000);
        expect(prepare).toHaveBeenCalledTimes(2);
        expect(c.of('二')).toBe('b.wav');
        // A fight is told at once.
        await c.update(voice(true), () => ({ texts: ['一', '二'], named: ['二'] }), true, 4100);
        expect(prepare.mock.lastCall?.[3]).toBe(true);
    });

    it('keeps to the voice the player generated, in which names are made by themselves', async () => {
        const prepare = vi.fn().mockResolvedValue({ clips: {}, left: 1, ready: true });
        const c = createVoiceClips(prepare);
        const v = voice(true);
        const texts = () => ({ texts: ['一', '甲'], named: ['甲'] });
        await c.update(v, texts, false, 0);
        expect(prepare.mock.lastCall?.[4]).toEqual([]);
        v.ai.made = pickedVoice(v);
        await c.update(v, texts, false, 2000);
        expect(prepare.mock.lastCall?.[4]).toEqual(['甲']);
        v.ai.pitch = 10;
        await c.update(v, texts, false, 4000);
        expect(prepare.mock.lastCall?.[1].pitch).toBe(0);
    });

    it('never bothers the backend while off, and stops it once turned off', async () => {
        const prepare = vi.fn().mockResolvedValue({ clips: { 一: 'a.wav' }, left: 0, ready: true });
        const c = createVoiceClips(prepare);
        await c.update(voice(false), () => ({ texts: ['一'], named: [] }), false, 0);
        expect(prepare).not.toHaveBeenCalled();
        await c.update(voice(true), () => ({ texts: ['一'], named: [] }), false, 0);
        prepare.mockResolvedValue({ clips: {}, left: 0, ready: true });
        await c.update(voice(false), () => ({ texts: ['一'], named: [] }), false, 3000);
        expect(prepare.mock.lastCall?.[2]).toEqual([]);
        expect(c.of('一')).toBeUndefined();
        await c.update(voice(false), () => ({ texts: ['一'], named: [] }), false, 6000);
        expect(prepare).toHaveBeenCalledTimes(2);
    });

    it('speaks with Windows after a failure and tries again later', async () => {
        const prepare = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue({ clips: { 一: 'a.wav' }, left: 0, ready: true });
        const c = createVoiceClips(prepare);
        await c.update(voice(true), () => ({ texts: ['一'], named: [] }), false, 0);
        await c.update(voice(true), () => ({ texts: ['一'], named: [] }), false, 5000);
        expect([prepare.mock.calls.length, c.of('一')]).toEqual([1, undefined]);
        await c.update(voice(true), () => ({ texts: ['一'], named: [] }), false, 10_000);
        expect(c.of('一')).toBe('a.wav');
    });
});
