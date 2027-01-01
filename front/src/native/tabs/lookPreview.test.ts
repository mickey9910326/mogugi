import { beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultOverlaySettings } from '@/lib/overlaySettings';
import { itemKey, type SectionId } from '@/lib/overlaySections';
import { sectionOf } from '@/overlay/sectionView';
import { alertsPreview, dpsPreview, fieldPreview, framePreview, pagePreview, type Preview } from './lookPreview';

beforeAll(() => { vi.stubGlobal('__host', { textWidth: (s: string) => s.length / 2, figureDrop: () => 0.1 }); });

const show = (section: SectionId, only?: string, change: (s: ReturnType<typeof defaultOverlaySettings>) => void = () => {}) => {
    const s = defaultOverlaySettings();
    change(s);
    const sec = sectionOf(s, section);
    const frame = { look: sec.look, keys: only ? [only] : sec.items.map(itemKey), title: '標題', name: '框' };
    return section === 'misc' ? framePreview(s, section, frame, '我') : pagePreview(s, section, [frame], '我');
};
const words = (p: Preview) => p.layer.texts.map(t => t.text);
const inside = (p: Preview) => {
    for (const r of [...p.layer.rects, ...p.layer.texts]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(p.w + 0.01);
        expect(r.y + r.h).toBeLessThanOrEqual(p.h + 0.01);
    }
};

describe('look preview', () => {
    it('draws the reminders in their own looks, and fits at the largest', () => {
        const s = defaultOverlaySettings();
        const p = alertsPreview(s, [{ text: '甲', look: { px: 20 } }, { text: '乙' }], 300);
        expect(words(p)).toEqual(['甲', '乙']);
        expect(p.layer.texts[0].size).not.toBe(p.layer.texts[1].size);
        inside(p);
        s.scale = 150;
        inside(alertsPreview(s, [1, 2, 3, 4].map(n => ({ text: `第${n}句`, loud: true, look: { px: 60 } })), 300));
    });
    it('draws the rows of 簡易戰鬥資訊', () => {
        const s = defaultOverlaySettings();
        for (const scale of [100, 150]) {
            s.scale = scale;
            const p = dpsPreview(s, 5, 300);
            expect(p.layer.texts.length).toBeGreaterThan(5);
            inside(p);
        }
    });
    it.each(['ccBoss', 'ccSelf', 'ccParty', 'burst', 'misc', 'cooldown'] as const)('%s fits, at the largest sizes too', section => {
        for (const big of [false, true]) {
            const p = show(section, undefined, s => {
                if (!big) return;
                s.scale = 150;
                Object.assign(sectionOf(s, section).look, { size: 'c', px: 96, text: 'c', tpx: 24, title: true });
            });
            expect(p.layer.tiles.length).toBeGreaterThan(0);
            inside(p);
        }
    });
    it('names every state of 安全屋, one in the colour of oneself', () => {
        const p = show('misc', '907622');
        expect(words(p)).toEqual(expect.arrayContaining(['平常', '快到了', '指定隊友', '指定自己', '安全屋']));
        expect(words(p)).not.toContain('我');
        expect(p.layer.tiles.map(t => t.sec)).toEqual(['40', '10', '2', '2']);
        expect(new Set(p.layer.tiles.slice(1).map(t => t.border)).size).toBe(2);
    });
    it('lights 籠罩之神的奇蹟 up as it comes and near its end', () => {
        const p = show('misc', '952407');
        expect(p.layer.tiles.map(t => [t.sec, t.border >= 0])).toEqual([['20', true], ['12', false], ['5', true]]);
        expect(words(p)).toEqual(expect.arrayContaining(['剛出現', '出現中', '快到時間', '3/10']));
        expect(show('misc', '952407', s => { s.misc.items[2].warnHl = false; }).layer.tiles.every(t => t.border < 0)).toBe(true);
    });
    it('shows an item that is switched off, and follows the look', () => {
        const p = show('misc', '428', s => { s.misc.items[0].enabled = false; s.misc.look.size = 's'; });
        expect(p.layer.tiles.map(t => t.px)).toEqual([28, 28]);
    });
    it('信念 tells the time until it fires, and no time after', () => {
        const p = show('misc', '428');
        expect(p.layer.tiles.map(t => t.sec)).toEqual(['3:48', '']);
        expect(words(p)).toEqual(expect.arrayContaining(['62%', '觸發中', '離觸發', '觸發後']));
    });
    it('draws every state of a 爆發提示 item in its own opacity', () => {
        const p = show('burst', '803', s => {
            s.burst.look.dim = 80;
            s.burst.items.find(i => i.id === 803)!.dims = { none: 30 };
        });
        expect(p.layer.tiles.map(t => t.alpha)).toEqual([0.8, 0.3, 0.8]);
        expect(words(p)).toEqual(expect.arrayContaining(['施放中', '沒有', '生效中']));
        expect(words(show('burst', '900207'))).toContain('演奏中');
    });
    it('names the frames of a page when there are several', () => {
        const s = defaultOverlaySettings();
        const [a, b] = s.ccSelf.items.map(itemKey);
        const frame = (key: string, name: string) => ({ look: s.ccSelf.look, keys: [key], title: '', name });
        const p = pagePreview(s, 'ccSelf', [frame(a, '甲'), frame(b, '乙'), { ...frame(a, '丙'), keys: [] }], '我');
        expect(words(p)).toEqual(expect.arrayContaining(['甲', '乙']));
        expect(words(p)).not.toContain('丙');
        expect(words(pagePreview(s, 'ccSelf', [frame(a, '甲')], '我'))).not.toContain('甲');
    });
    it('draws the rocks before and after, and the orbs', () => {
        const s = defaultOverlaySettings();
        for (const scale of [80, 150]) {
            s.scale = scale;
            for (const id of ['rocks', 'orbs'] as const) inside(fieldPreview(s, id, 220));
        }
        expect(words(fieldPreview(s, 'rocks', 220))).toEqual(expect.arrayContaining(['快落下', '落下後']));
        expect(words(fieldPreview(s, 'orbs', 220))).toContain('62%');
    });
});
