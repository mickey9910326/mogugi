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
    lefts.flatMap(l => step(l, hits, total).fires.map(f => f.voiceText));

it('tells a ball as it comes and once near its end, and the next one again', () => {
    const step = setup();
    expect(said(step, [19.8, 12, 5.1, 4.9, 1, null, 19.9])).toEqual(['籠罩出現 20 秒', '籠罩剩 5 秒', '籠罩出現 20 秒']);
    // No moment without one in between.
    expect(said(step, [4.5, 19.9])).toEqual(['籠罩剩 5 秒', '籠罩出現 20 秒']);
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
    expect(said(setup(), [19.9, 2.4])).toEqual(['籠罩出現 20 秒', '籠罩剩 3 秒']);
});
it('keeps its text while the same ball is up', () => {
    const step = setup();
    const a = step(19.9), b = step(5), c = step(null), d = step(19.9);
    expect([...a.ccLive]).toEqual([a.fires[0].castKey]);
    expect(b.ccLive).toEqual(a.ccLive);
    expect(c.ccLive.size).toBe(0);
    expect(d.ccLive).not.toEqual(a.ccLive);
});
