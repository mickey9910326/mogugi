import { describe, expect, it } from 'vitest';
import type { EntityActor } from '@/eventActor';
import { createCcNotices } from './ccNotices';
import { createPartyNotices } from './partyNotices';
import { emptyNotice, normalizeCcSection, type CcItem, type CcNotice, type NoticeKind } from './overlaySections';

const on = (o: Partial<CcNotice> = {}): CcNotice => ({ ...emptyNotice(), text: true, voice: true, ...o });
const item = (notices: Partial<Record<NoticeKind, CcNotice>>, o: Partial<CcItem> = {}): CcItem => ({
    id: 1, ids: [1], enabled: true, label: '戰場', icon: { kind: 'cc', id: 1 }, warnSec: 10, warnHl: true, goneHl: true, renew: 0,
    arcana: [], mateArcana: [], notices, ...o,
});
const NAMES: Record<string, string> = { me: '我', a: '甲', b: '乙', c: '丙' };

/** Steps every 0.1 s from 100; `end`: when the CC of each ends. */
function run(end: (id: string, now: number) => number, o: { party: string[]; mate?: CcItem; self?: CcItem; withSelf?: boolean; to?: number; size?: number }) {
    const each = createCcNotices(), grouped = createPartyNotices();
    const out: { at: number; text: string; sub?: string; voice: string; castKey: string }[] = [];
    let live = new Set<string>();
    const sec = (section: 'ccSelf' | 'ccParty', it?: CcItem) => ({ ...normalizeCcSection(null, section), items: it ? [it] : [] });
    const holders = (ids: string[]) => ids.map(id => ({ id, name: NAMES[id] }));
    for (let t = 1000; t <= (o.to ?? 112) * 10; t++) {
        const now = t / 10;
        const actors = Object.fromEntries(['me', ...o.party].map(id => [id, { conditionMap: end(id, now) > now ? { 1: { At: 50, DisableAt: end(id, now) } } : {} } as unknown as EntityActor]));
        const s = each.step({
            now, actors, ownArcana: null, arcanaOf: () => null, nameOf: () => '戰場的序曲', sections: [
                { id: 'ccSelf', sec: sec('ccSelf', o.self), holders: o.withSelf ? [] : holders(['me']) },
                { id: 'ccParty', sec: sec('ccParty', o.mate), holders: holders(o.withSelf ? ['me', ...o.party] : o.party) },
            ],
        });
        const r = grouped.step({ ...s, now, ownerId: 'me', partySize: o.size ?? o.party.length + 1 });
        live = r.ccLive;
        for (const f of r.fires) out.push({ at: now, text: f.showText ? f.text : '', voice: f.voice ? f.voiceText : '', castKey: f.castKey, ...(f.sub ? { sub: f.sub } : {}) });
    }
    return { out, live };
}
const said = (r: ReturnType<typeof run>) => r.out.map(x => [x.text, x.sub, x.voice]);
const warn = item({ warn: on() });

describe('createPartyNotices', () => {
    it('the whole party is one reminder, at once when all are in', () => {
        const r = run(() => 115, { party: ['a', 'b', 'c'], mate: warn, self: warn });
        expect(said(r)).toEqual([['全隊 戰場的序曲 剩 10 秒', undefined, '全隊 戰場 10 秒']]);
        expect(r.out[0].at).toBe(105);
    });

    it('the moments between the players of one song do not part them', () => {
        const late: Record<string, number> = { me: 0, a: 0.1, b: 0.28, c: 0.2 };
        expect(said(run(id => 115 + late[id], { party: ['a', 'b', 'c'], mate: warn, self: warn }))).toHaveLength(1);
    });

    it('a part of the party is counted, with the names below; oneself is told apart', () => {
        const r = run(id => (id === 'c' ? 200 : 115), { party: ['a', 'b', 'c'], mate: warn, self: warn });
        expect(said(r)).toEqual([['戰場的序曲 剩 10 秒', undefined, '戰場 10 秒'], ['2 人 戰場的序曲 剩 10 秒', '甲、乙', '兩人 戰場 10 秒']]);
        expect(r.out[0].at).toBeLessThanOrEqual(105.7);
    });

    it('all teammates but oneself is no 全隊', () => {
        expect(said(run(id => (id === 'me' ? 200 : 115), { party: ['a', 'b', 'c'], mate: warn, self: warn })).map(x => x[2])).toEqual(['三人 戰場 10 秒']);
        expect(said(run(() => 115, { party: ['a', 'b'], mate: warn })).map(x => x[2])).toEqual(['兩人 戰場 10 秒']);
    });

    it('one teammate is told by name; alone one is told as before', () => {
        expect(said(run(id => (id === 'a' ? 115 : 200), { party: ['a', 'b'], mate: warn, self: warn }))).toEqual([['甲 戰場的序曲 剩 10 秒', undefined, '甲 戰場 10 秒']]);
        const alone = run(() => 115, { party: [], self: warn, mate: warn });
        expect(alone.out.map(x => [x.at, x.voice])).toEqual([[105, '戰場 10 秒']]);
    });

    it('with 自身 CC merged the own row counts for 全隊, and is told by name else', () => {
        expect(said(run(() => 115, { party: ['a', 'b'], mate: warn, withSelf: true })).map(x => x[2])).toEqual(['全隊 戰場 10 秒']);
        expect(said(run(id => (id === 'b' ? 200 : 115), { party: ['a', 'b'], mate: warn, withSelf: true })).map(x => x[2])).toEqual(['我 戰場 10 秒', '甲 戰場 10 秒']);
    });

    it('the own reminder is kept when the one of the party does less', () => {
        const r = run(() => 115, { party: ['a', 'b'], mate: item({ warn: on({ text: false }) }), self: warn });
        expect(said(r)).toEqual([['戰場的序曲 剩 10 秒', undefined, '戰場 10 秒'], ['', '甲、乙', '兩人 戰場 10 秒']]);
    });

    it('players far apart are told one by one', () => {
        expect(said(run(id => (id === 'a' ? 115 : 117), { party: ['a', 'b'], mate: warn })).map(x => x[2])).toEqual(['甲 戰場 10 秒', '乙 戰場 10 秒']);
    });

    it('a cast renewed while it waited is not told; the text stays while one of the casts does', () => {
        const renewed = run((id, now) => (id === 'c' ? 300 : id === 'a' && now >= 105.3 ? 200 : 115), { party: ['a', 'b', 'c'], mate: warn });
        expect(said(renewed).map(x => x[2])).toEqual(['乙 戰場 10 秒']);
        const half = (to: number) => run((id, now) => (id === 'a' && now >= 107 ? 200 : id === 'b' && now >= 109 ? 200 : 115), { party: ['a', 'b'], mate: warn, to });
        const at = (to: number) => { const r = half(to); return r.live.has(r.out[0].castKey); };
        expect([at(106), at(108), at(110)]).toEqual([true, true, false]);
    });
});
