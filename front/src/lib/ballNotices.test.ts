import { expect, it } from 'vitest';
import { createBallNotices } from './ballNotices';
import { BALL_ITEM, defaultCcItem, emptyNotice, type CcItem } from './overlaySections';

const on = { ...emptyNotice(), voice: true };
const setup = (o: Partial<CcItem> = {}) => {
    const item = { ...defaultCcItem('misc', BALL_ITEM, ''), notices: { appear: on, warn: on }, ...o };
    const c = createBallNotices();
    return (left: number | null, hits = 5, total = 10) => c.step({
        item, balls: left === null ? [] : [{ id: 'b', left, hits, total }], nameOf: () => '王', ccName: '神的奇蹟',
    });
};
const said = (step: ReturnType<typeof setup>, lefts: (number | null)[], hits?: number, total?: number) =>
    lefts.flatMap(l => step(l, hits, total).fires.filter(f => f.voice).map(f => f.voiceText));

it('tells a ball as it comes and once near its end, and the next one again', () => {
    const step = setup();
    expect(said(step, [19.8, 12, 5.8, 5.6, 1, null, 19.9])).toEqual(['籠罩出現 20 秒', '籠罩剩 5 秒', '籠罩出現 20 秒']);
    // No moment without one in between.
    expect(said(step, [5.5, 19.9])).toEqual(['籠罩剩 5 秒', '籠罩出現 20 秒']);
});
it('has less time for the ball of 8 hits', () => {
    expect(said(setup(), [14.9, 4.9], 8, 8)).toEqual(['籠罩出現 15 秒', '籠罩剩 5 秒']);
});
it('is quiet about one seen late, without hits left, or while off', () => {
    expect(said(setup(), [10, 9])).toEqual([]);
    expect(said(setup(), [4, 3])).toEqual([]);
    expect(said(setup({ notices: { warn: on } }), [6, 4], 0)).toEqual([]);
    expect(said(setup({ enabled: false }), [19.9, 4])).toEqual([]);
    expect(said(setup({ notices: undefined }), [19.9, 4])).toEqual([]);
});
it('says what is really left when the moment was missed', () => {
    expect(said(setup(), [19.9, 2.4])).toEqual(['籠罩出現 20 秒', '籠罩剩 2 秒']);
});
it('starts the voice early, so that the number is heard in time, and the text at its second', () => {
    const at = (o: Partial<CcItem>) => {
        const step = setup(o);
        return Array.from({ length: 29 }, (_, i) => 7 - i * 0.25)
            .flatMap(l => step(l).fires.map(f => `${l} ${f.voice ? f.voiceText : ''}${f.showText ? f.text : ''}`));
    };
    const both = { ...on, text: true };
    expect(at({ notices: { warn: both } })).toEqual(['5.5 籠罩剩 5 秒', '5 籠罩剩 5 秒']);
    expect(at({ count: true, warnSec: 2, notices: { warn: both } })).toEqual(['2.5 籠罩 二', '2 籠罩剩 2 秒', '1.25 一', '1 籠罩剩 1 秒']);
    // Words or a file of the player's own start at the second itself.
    expect(at({ notices: { warn: { ...on, voiceMessage: '剩 {秒}' } } })).toEqual(['5 剩 5']);
    expect(at({ notices: { warn: { ...on, sound: 'C:/a.wav' } } })).toEqual(['5 籠罩剩 5 秒']);
});
it('counts every second down, and stops as it is hit away', () => {
    const step = setup({ count: true });
    const ticks = Array.from({ length: 30 }, (_, i) => 7 - i * 0.25);
    expect(said(step, ticks)).toEqual(['籠罩 五', '四', '三', '二', '一']);
    expect(said(step, [20, 5.6, 4.2])).toEqual(['籠罩出現 20 秒', '籠罩 五', '四']);
    expect(said(step, [2.9], 0)).toEqual([]);
    // Seen in the middle of a second: it waits for the next.
    expect(said(setup({ count: true }), [8, 5.1, 4.6])).toEqual(['籠罩 四']);
    const texts = setup({ count: true, notices: { warn: { ...on, text: true, sound: 'C:/a.wav' } } });
    expect([6, 5, 4].flatMap(l => texts(l).fires.map(f => [f.text, f.voice]))).toEqual([['籠罩剩 5 秒', false], ['籠罩剩 5 秒', true], ['籠罩剩 4 秒', false]]);
});
it('keeps its text while the same ball is up', () => {
    const step = setup();
    const a = step(19.9), b = step(5), c = step(null), d = step(19.9);
    expect([...a.ccLive]).toEqual([a.fires[0].castKey]);
    expect(b.ccLive).toEqual(a.ccLive);
    expect(c.ccLive.size).toBe(0);
    expect(d.ccLive).not.toEqual(a.ccLive);
});
