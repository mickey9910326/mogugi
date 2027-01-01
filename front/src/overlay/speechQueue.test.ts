import { describe, it, expect, vi, afterEach } from 'vitest';
import { defaultAiVoice } from '@/lib/overlaySettings';
import { createSpeechQueue } from './speechQueue';

const voice = { voiceName: '', rate: 1.5, volume: 50, muted: false, ai: defaultAiVoice() };

function fakeSynth(voices: { name: string; lang: string }[] = []) {
    const spoken: { text: string; sound?: string; voice?: { name: string }; rate: number; volume: number; onend?: () => void }[] = [];
    const synth = {
        speak: (u: (typeof spoken)[number]) => { spoken.push(u); },
        cancel: () => { spoken.length = 0; },
        getVoices: () => voices,
    } as unknown as SpeechSynthesis;
    return { synth, spoken };
}

afterEach(() => { vi.useRealTimers(); });

describe('speechQueue', () => {
    it('plays the file made of a text, but the file of the player first', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0, text => (text === '一' ? 'made.wav' : undefined));
        q.sayAll([{ text: '一' }, { text: '一', sound: 'own.wav' }, { text: '二' }], voice);
        spoken[0].onend!();
        spoken[1].onend!();
        expect(spoken.map(x => [x.text, x.sound])).toEqual([['一', 'made.wav'], ['一', 'own.wav'], ['二', undefined]]);
    });

    it('leaves out what has ended by its turn', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0);
        let dead = false;
        q.say('一', voice);
        q.say('二', voice, { over: () => dead });
        q.say('三', voice, { over: () => false });
        dead = true;
        spoken[0].onend!();
        expect(spoken.map(u => u.text)).toEqual(['一', '三']);
    });

    it('a stuck utterance is cancelled and the queue moves on', () => {
        vi.useFakeTimers();
        const { synth, spoken } = fakeSynth();
        const cancel = vi.spyOn(synth, 'cancel');
        let t = 0;
        const q = createSpeechQueue(synth, () => t);
        q.say('一', voice);
        q.say('二', voice);
        t = 2000;
        vi.advanceTimersByTime(9_999);
        expect(spoken.map(u => u.text)).toEqual(['一']);
        vi.advanceTimersByTime(2);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(spoken.map(u => u.text)).toEqual(['二']);
    });

    it('a normal end does not trigger the watchdog', () => {
        vi.useFakeTimers();
        const { synth, spoken } = fakeSynth();
        const cancel = vi.spyOn(synth, 'cancel');
        const q = createSpeechQueue(synth, () => 0);
        q.say('一', voice);
        spoken[0].onend!();
        vi.advanceTimersByTime(60_000);
        expect(cancel).not.toHaveBeenCalled();
    });

    it('speaks the first at once with rate and volume (0-1)', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0);
        q.say('一', voice);
        expect(spoken.map(u => u.text)).toEqual(['一']);
        expect(spoken[0].rate).toBe(1.5);
        expect(spoken[0].volume).toBe(0.5);
    });

    it('drops queued items that waited more than 5 seconds', () => {
        const { synth, spoken } = fakeSynth();
        let t = 0;
        const q = createSpeechQueue(synth, () => t);
        q.say('一', voice);
        q.say('二', voice);
        q.say('三', voice);
        t = 5001;
        spoken[0].onend!();
        expect(spoken.map(u => u.text)).toEqual(['一']);
    });

    it('speaks a queued item that waited under 5 seconds', () => {
        const { synth, spoken } = fakeSynth();
        let t = 0;
        const q = createSpeechQueue(synth, () => t);
        q.say('一', voice);
        q.say('二', voice);
        t = 4900;
        spoken[0].onend!();
        expect(spoken.map(u => u.text)).toEqual(['一', '二']);
    });

    it('says a text with a speed or volume of its own apart from the rest', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0, (text, rate) => (rate === 2 ? `${text}.wav` : undefined));
        q.sayAll([{ text: '一' }, { text: '二', own: { volume: 10 } }, { text: '三' }, { text: '四', own: { rate: 2 } }], voice);
        for (let i = 0; i < 3; i++) spoken[i].onend?.();
        expect(spoken.map(x => [x.text, x.rate, x.volume, x.sound])).toEqual([
            ['一，三', 1.5, 0.5, undefined], ['二', 1.5, 0.1, undefined], ['四', 2, 0.5, '四.wav'],
        ]);
    });

    it('leaves a Chinese text to a Chinese voice', () => {
        const { synth, spoken } = fakeSynth([{ name: 'A', lang: 'en-US' }, { name: 'B', lang: 'zh-TW' }]);
        const q = createSpeechQueue(synth, () => 0);
        for (const text of ['安全屋', 'Mogu']) q.say(text, { ...voice, voiceName: 'A' });
        spoken[0].onend!();
        expect(spoken.map(x => x.voice?.name)).toEqual(['B', 'A']);
    });

    it('picks the named voice, else the first zh-TW one', () => {
        const voices = [{ name: 'A', lang: 'en-US' }, { name: 'B', lang: 'zh-TW' }, { name: 'C', lang: 'zh-TW' }];
        const a = fakeSynth(voices);
        createSpeechQueue(a.synth, () => 0).say('x', { ...voice, voiceName: 'C' });
        expect(a.spoken[0].voice!.name).toBe('C');
        const b = fakeSynth(voices);
        createSpeechQueue(b.synth, () => 0).say('x', { ...voice, voiceName: 'nope' });
        expect(b.spoken[0].voice!.name).toBe('B');
    });

    it('cancel clears the queue', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0);
        q.say('一', voice);
        q.say('二', voice);
        const first = spoken[0];
        q.cancel();
        first.onend?.();
        expect(spoken).toEqual([]);
    });

    it('joins the waiting texts, identical ones once', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0);
        q.say('一', voice);
        for (const x of ['二', '三', '二']) q.say(x, voice);
        spoken[0].onend!();
        expect(spoken.map(u => u.text)).toEqual(['一', '二，三']);
    });

    it('one batch is merged before the first starts', () => {
        const { synth, spoken } = fakeSynth();
        createSpeechQueue(synth, () => 0).sayAll([{ text: '一' }, { text: '二' }], voice);
        expect(spoken.map(u => u.text)).toEqual(['一，二']);
    });

    it('a sound plays alone, with its path on the utterance', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0);
        q.sayAll([{ text: '一' }, { text: '鈴', sound: 'C:/a.wav' }, { text: '二' }], voice);
        expect([spoken[0].text, spoken[0].sound]).toEqual(['一，二', undefined]);
        spoken[0].onend!();
        expect([spoken[1].text, spoken[1].sound]).toEqual(['鈴', 'C:/a.wav']);
    });

    it('one sound asked for by several members waits once', () => {
        const { synth, spoken } = fakeSynth();
        const q = createSpeechQueue(synth, () => 0);
        q.sayAll(['一', '二', '三'].map(text => ({ text, sound: 'C:/a.wav' })), voice);
        spoken[0].onend!();
        expect(spoken).toHaveLength(1);
    });

    it('first items go ahead of the waiting ones without cutting the running one', () => {
        const { synth, spoken } = fakeSynth();
        const cancel = vi.spyOn(synth, 'cancel');
        const q = createSpeechQueue(synth, () => 0);
        q.say('一', voice);
        q.say('二', voice);
        q.say('安全屋', voice, { first: true });
        q.say('隕石', voice, { first: true });
        expect(spoken.map(u => u.text)).toEqual(['一']);
        spoken[0].onend!();
        expect(spoken[1].text).toBe('安全屋，隕石，二');
        expect(cancel).not.toHaveBeenCalled();
    });

    it('the watchdog scales with the joined text', () => {
        vi.useFakeTimers();
        const { synth, spoken } = fakeSynth();
        const cancel = vi.spyOn(synth, 'cancel');
        createSpeechQueue(synth, () => 0).sayAll([{ text: '一'.repeat(10) }, { text: '二'.repeat(10) }], voice);
        vi.advanceTimersByTime(21 * 600 - 1);
        expect([cancel.mock.calls.length, spoken.length]).toEqual([0, 1]);
        vi.advanceTimersByTime(2);
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('drops a second of a countdown that waited into the next one', () => {
        const { synth, spoken } = fakeSynth();
        let now = 0;
        const q = createSpeechQueue(synth, () => now);
        q.say('很長的一句', voice);
        q.say('五', voice, { count: true, first: true });
        now = 1000;
        q.say('四', voice, { count: true, first: true });
        now = 1500;
        spoken[0].onend!();
        expect(spoken.map(x => x.text)).toEqual(['很長的一句', '四']);
    });

    it('does nothing without a synth', () => {
        const q = createSpeechQueue(null, () => 0);
        expect(() => { q.say('x', voice); q.cancel(); }).not.toThrow();
    });
});
