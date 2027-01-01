import { describe, expect, it } from 'vitest';
import type { EntityActor } from '@/eventActor';
import { createCcNotices } from './ccNotices';
import { emptyNotice, normalizeCcSection, type CcItem, type CcNotice, type CcSectionId } from './overlaySections';

const on = (o: Partial<CcNotice> = {}): CcNotice => ({ ...emptyNotice(), text: true, voice: true, ...o });
const item = (o: Partial<CcItem>): CcItem => ({
    id: 1, ids: [1], enabled: true, label: '戰場', icon: { kind: 'cc', id: 1 }, warnSec: 10, warnHl: true, goneHl: true, renew: 0,
    arcana: [], mateArcana: [], ...o,
});
type Cast = [id: number, at: number, end: number];

/** Steps every 0.25 s; `casts` gives what the holder has at a time. */
function run(it: CcItem, casts: (now: number) => Cast[], to: number, o: { section?: CcSectionId; judged?: (now: number) => boolean; arcana?: number } = {}) {
    const n = createCcNotices();
    const out: [number, string, string][] = [];
    const section = o.section ?? 'ccSelf';
    for (let now = 100; now <= to; now += 0.25) {
        const conditionMap = Object.fromEntries(casts(now).filter(c => c[2] === 0 || c[2] > now).map(([id, At, DisableAt]) => [id, { At, DisableAt }]));
        const s = n.step({
            now, actors: { me: { conditionMap } as unknown as EntityActor }, ownArcana: null, arcanaOf: () => o.arcana ?? null, nameOf: () => '戰場的序曲',
            sections: o.judged?.(now) === false ? [] : [{ id: section, sec: { ...normalizeCcSection(null, section), items: [it] }, holders: [{ id: 'me', name: '阿明' }] }],
        });
        for (const f of s.fires) out.push([now, f.showText ? f.text : '', f.voice ? f.voiceText : '']);
    }
    return out;
}

describe('createCcNotices', () => {
    const all = { appear: on(), warn: on(), gone: on() };

    it('tells the start, the last seconds and the end, each by its own sentence', () => {
        expect(run(item({ notices: all }), now => (now >= 101 ? [[1, 101, 121]] : []), 125)).toEqual([
            [101, '戰場的序曲 出現', '戰場'], [111, '戰場的序曲 剩 10 秒', '戰場 10 秒'], [121.5, '戰場的序曲 消失了', '戰場消失'],
        ]);
    });
    it('only the ways that are on, with the own sentence and the name of a teammate', () => {
        const it = item({ notices: { warn: on({ voice: false, textMessage: '{名字}的{CC}{秒}' }), gone: on({ text: false }) } });
        expect(run(it, () => [[1, 100, 112]], 114, { section: 'ccParty' })).toEqual([[102, '阿明的戰場的序曲10', ''], [112.5, '', '阿明 戰場消失']]);
    });
    it('several points; a cast that is renewed in time starts over and never counts as gone', () => {
        const it = item({ warnAt: [15, 5], notices: { ...all, appear: on() } });
        const casts = (now: number): Cast[] => (now < 112 ? [[1, 90, 120]] : now < 112.25 ? [] : [[1, 112, 142]]);
        expect(run(it, casts, 138).map(r => r[2])).toEqual(['戰場 15 秒', '戰場 15 秒', '戰場 5 秒']);
    });
    it('不提醒條件 holds the warning back, and tells it late once that CC drops', () => {
        const it = item({ renew: 2, notices: { warn: on() } });
        expect(run(it, () => [[1, 90, 115], [2, 90, 200]], 114)).toEqual([]);
        expect(run(it, now => (now < 110 ? [[1, 90, 115], [2, 90, 200]] : [[1, 90, 115]]), 114).map(r => [r[0], r[2]])).toEqual([[110, '戰場 5 秒']]);
    });
    it('tells nothing for what ran before, for leaving, or for a hidden teammate', () => {
        expect(run(item({ notices: all }), () => [[1, 50, 105]], 104)).toEqual([]);
        expect(run(item({ notices: all }), now => (now < 103 ? [[1, 90, 200]] : []), 110, { judged: now => now < 103 })).toEqual([]);
        expect(run(item({ notices: all, mateArcana: [3] }), () => [[1, 100, 105]], 110, { section: 'ccParty', arcana: 4 })).toEqual([]);
        expect(run(item({ notices: all, enabled: false }), () => [[1, 100, 105]], 110)).toEqual([]);
    });
});

describe('saved reminders', () => {
    const load = (o: object) => normalizeCcSection({ items: [{ id: 1, ...o }] }, 'ccSelf').items[0];
    it('an item without any keeps its old form; broken parts are dropped', () => {
        expect('notices' in load({})).toBe(false);
        expect('warnAt' in load({ warnAt: ['x', -1] })).toBe(false);
        expect(load({ notices: { warn: { text: true, sound: 3 }, gone: {}, other: { text: true } }, warnAt: [5, 30, 5] }))
            .toMatchObject({ notices: { warn: on({ voice: false }) }, warnAt: [30, 5] });
    });
});
