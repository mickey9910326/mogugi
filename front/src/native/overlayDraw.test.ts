import { beforeAll, describe, expect, it, vi } from 'vitest';
import { computed } from 'vue';
import type { TileVM } from '@/lib/overlayTiles';
import { add, alertsBox, clusters, dpsBox, emptyLayer, fieldBox, fontChanged, gridBox, panelColor, sweepPath, textWidth, tilesBox, wrap, type TileStyle } from './overlayDraw';

// Every letter is half as wide as the text is high.
beforeAll(() => { vi.stubGlobal('__host', { textWidth: (s: string) => s.length / 2 }); });

const tile = (key: string, o: Partial<TileVM> = {}): TileVM => ({
    key, holderId: 'a', hl: false, mask: 0, isSelf: false, holderName: '', fixedLabel: false, label: '', itemLabel: '',
    icon: { kind: 'skill', id: 1 }, sec: '', state: 'ok', faint: false, ...o,
} as TileVM);
const style: TileStyle = { px: 36, dim: 40, textPx: 12, highlight: { warn: '#ff0000', gone: '#00ff00', ok: '#0000ff' } };
const opts = { title: '', textPx: 12, bg: 'rgba(1,2,3,0.5)', pad: 4, editing: false };
const flow = (keys: string[], width: number, lifted: string[] = [], at: number | null = null) =>
    tilesBox(keys.map(k => ({ tile: tile(k), label: '' })), width, style, opts, lifted, at);

describe('tiles', () => {
    it('wraps at the width of the frame', () => {
        const b = flow(['a', 'b', 'c'], 80);
        expect(b.keys.map(k => [k.r.l, k.r.t])).toEqual([[0, 0], [42, 0], [0, 40]]);
        expect(b.h).toBe(76);
        expect(b.layer.rects[0]).toMatchObject({ x: -4, y: -4, w: 86, h: 84, color: 0x010203, alpha: 0.5 });
    });
    it('leaves out a lifted tile and shows where it would land', () => {
        const b = flow(['a', 'b', 'c'], 200, ['b'], 1);
        expect(b.keys.map(k => k.key)).toEqual(['a', 'c']);
        expect(b.layer.rects.at(-1)).toMatchObject({ x: 42, w: 3 });
    });
    it('draws nothing without tiles', () => {
        const b = flow([], 200);
        expect([b.h, b.ink.w, b.layer.rects.length]).toEqual([0, 0, 0]);
    });
    it('marks a tile by its state', () => {
        const at = (o: Partial<TileVM>) => tilesBox([{ tile: tile('a', o), label: '' }], 99, style, opts, [], null).layer.tiles[0];
        expect(at({ state: 'warn' }).border).toBe(-1);
        expect(at({ state: 'warn', hl: true })).toMatchObject({ border: 0xff0000, badge: 0xff0000 });
        expect(at({ state: 'gone', hl: true })).toMatchObject({ border: 0x00ff00, badge: -1, gone: true });
        expect(at({ state: 'ready' }).border).toBe(0x0000ff);
        expect(at({ faint: true }).alpha).toBe(0.4);
    });
    it('keeps a column for an item only some members have', () => {
        const rows = [{ id: '1', name: '甲', cells: [tile('a'), null] }, { id: '2', name: '乙', cells: [null, tile('b')] }];
        const b = gridBox(rows as never, () => '', style, opts, [], null);
        expect(b.keys.map(k => [k.key, k.r.l, k.r.t])).toEqual([['a', 13, 0], ['b', 55, 40]]);
    });
});

describe('mechanics', () => {
    const bg = 'rgba(1,2,3,0.5)';
    it('rings a casting tile with dashes, not a border', () => {
        const b = tilesBox([{ tile: tile('a', { state: 'casting' }), label: '' }], 99, style, { ...opts, bg: 'rgba(0,0,0,0)' }, [], null);
        expect(b.layer.tiles[0]).toMatchObject({ border: -1, glow: false });
        expect(b.layer.rects.length).toBeGreaterThan(8);
        expect(b.layer.rects.every(r => r.color === 0xe0b040 && Math.min(r.w, r.h) === 2)).toBe(true);
    });
    it('lights a tile in the colour of its state', () => {
        const draw = (o: Partial<TileVM>) => tilesBox([{ tile: tile('a', { tone: '#112233', ...o }), label: '' }], 99, style, { ...opts, bg: 'rgba(0,0,0,0)' }, [], null).layer;
        expect(draw({ state: 'ok' }).tiles[0]).toMatchObject({ border: 0x112233, glow: true, badge: 0x112233, gone: false });
        expect(draw({ state: 'gone', hl: true }).tiles[0]).toMatchObject({ border: 0x112233, badge: -1, gone: true });
        const cast = draw({ state: 'casting' });
        expect(cast.tiles[0]).toMatchObject({ border: -1, glow: false, badge: 0x112233 });
        expect(cast.rects.every(r => r.color === 0x112233)).toBe(true);
    });
    it('dots the four clocks before the rocks land, with the seconds once known', () => {
        const box = (sec: number | null) => fieldBox({ rocks: [], orbs: [], soon: { sec } }, 13, 440, bg, '#00ff00');
        expect(box(null).layer.rects).toHaveLength(41);
        expect(box(null).layer.texts.map(t => t.text)).toEqual(['3', '6', '9', '12', '隕石將至']);
        expect(box(2).layer.texts.at(-1)).toMatchObject({ text: '2', size: 26 });
        expect(box(2).h).toBe(140);
    });
    it('fills a lit rock, and all done turns the ring', () => {
        const box = (states: ('on' | 'lit' | 'done')[]) => fieldBox(
            { rocks: states.map((state, i) => ({ clock: (i + 1) * 3, state })), orbs: [] }, 13, 440, bg, '#00ff00').layer.rects;
        const some = box(['on', 'lit']);
        expect([some[1].alpha, some[2].alpha]).toEqual([0, 1]);
        expect(box(['done', 'done', 'done', 'done']).map(r => r.line)).toEqual(Array(5).fill(0x00ff00));
    });
    it('puts each orb\'s figures outside the ring on its side', () => {
        const orb = (clock: number) => ({ clock, life: 175.8e6, max: 214.4e6 });
        const b = fieldBox({ rocks: [], orbs: [orb(3), orb(7), orb(11)] }, 13, 440, bg, '#00ff00');
        const [three, seven, eleven] = b.layer.texts.filter(t => t.text.includes('點'));
        expect(three.text).toBe('3點 82% (175.8M/214.4M)');
        expect(three.x).toBeGreaterThan(280);
        for (const t of [seven, eleven]) expect(t.x + t.w).toBeLessThan(160);
        expect(seven.y - eleven.y).toBeGreaterThan(seven.h);
        expect(b.h).toBe(140);
    });
});

describe('texts', () => {
    it('breaks lines between words and between Chinese letters', () => {
        const by = (s: string) => s.length;
        expect(wrap('一二三四', 3, by)).toEqual(['一二三', '四']);
        expect(wrap('ab cd ef', 5, by)).toEqual(['ab cd', 'ef']);
        expect(wrap('abcdef', 3, by)).toEqual(['abcdef']);
        expect(wrap('', 3, by)).toEqual(['']);
    });
    it('puts the newest alert next to the anchored edge', () => {
        const items = [1, 2, 3].map(key => ({ key, text: `t${key}`, loud: key === 3 })) as never;
        const texts = (bottom: boolean) => alertsBox(items, 2, bottom, 10, 200, 'rgba(0,0,0,0)').layer.texts;
        expect(texts(false).map(t => t.text)).toEqual(['t3', 't2']);
        expect(texts(true).map(t => [t.text, t.pulse])).toEqual([['t2', 0], ['t3', 3]]);
    });
    it('cuts the name where the numbers of a row begin', () => {
        const rows = [{ id: '1', name: '甲', dps: 1, total: 2, share: 0.5, isSelf: true }, { id: '2', name: '乙', dps: 1, total: 2, share: 0.5, isSelf: false }];
        const look = { top: { boss: true, hpPct: true, hpLeft: true, time: true, partyDps: false }, columns: { dps: false, total: false, share: true } };
        const b = dpsBox({ boss: null, fightSec: null, partyDps: 0, rows }, look as never, 1, 10, 100, 'rgba(0,0,0,0)');
        expect(b.layer.texts.map(t => [t.text, t.x, t.w])).toEqual([['50.0%', 68, 26], ['甲', 6, 52]]);
    });
    it('reads the panel colours', () => expect(panelColor('rgba(1, 2, 3, 0.25)')).toEqual({ color: 0x010203, alpha: 0.25 }));
});

describe('shapes', () => {
    it('sweeps clockwise from the top', () => {
        expect(sweepPath(0)).toBe('');
        expect(sweepPath(0.25)).toBe('M50 50L50 0L100 0L100.0 50.0Z');
        expect(sweepPath(1)).toContain('L100 100');
    });
    it('moves, then scales', () => {
        const to = emptyLayer();
        add(to, flow(['a'], 99).layer, 10, 20, 2, 0.5);
        expect(to.tiles[0]).toMatchObject({ x: 20, y: 40, px: 72, unit: 2, alpha: 0.5 });
    });
    it('joins frames that overlap, also through a third one', () => {
        const box = (id: string, l: number, w: number) => ({ id, ink: { l, t: 0, w, h: 10 } });
        const ids = (l: ReturnType<typeof box>[]) => clusters(l).map(g => g.map(b => b.id).sort().join(''));
        expect(ids([box('a', 0, 10), box('b', 10, 10)])).toEqual(['a', 'b']);
        expect(ids([box('a', 0, 10), box('b', 15, 10), box('c', 8, 10)])).toEqual(['abc']);
    });
});

it('measures again after the font changed', () => {
    const w = computed(() => textWidth('font', 10));
    expect(w.value).toBe(20);
    vi.stubGlobal('__host', { textWidth: (s: string) => s.length });
    expect(w.value).toBe(20);
    fontChanged();
    expect(w.value).toBe(40);
    vi.stubGlobal('__host', { textWidth: (s: string) => s.length / 2 });
    fontChanged();
});
