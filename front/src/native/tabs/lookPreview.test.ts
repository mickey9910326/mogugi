import { beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultOverlaySettings } from '@/lib/overlaySettings';
import { itemKey, type SectionId } from '@/lib/overlaySections';
import { sectionOf } from '@/overlay/sectionView';
import { fieldPreview, framePreview, type Preview } from './lookPreview';

beforeAll(() => { vi.stubGlobal('__host', { textWidth: (s: string) => s.length / 2 }); });

const show = (section: SectionId, only?: string, change: (s: ReturnType<typeof defaultOverlaySettings>) => void = () => {}) => {
    const s = defaultOverlaySettings();
    change(s);
    const sec = sectionOf(s, section);
    return framePreview(s, section, sec.look, only ? [only] : sec.items.map(itemKey), '標題', '我');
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
        expect(words(p)).toEqual(expect.arrayContaining(['平常', '快到了', '指定隊友', '指定自己', '蘑菇雞', '我']));
        expect(p.layer.tiles.map(t => t.sec)).toEqual(['40', '10', '2', '2']);
        expect(new Set(p.layer.tiles.slice(1).map(t => t.border)).size).toBe(2);
    });
    it('shows an item that is switched off, and follows the look', () => {
        const p = show('misc', '428', s => { s.misc.items[0].enabled = false; s.misc.look.size = 's'; });
        expect(p.layer.tiles.map(t => t.px)).toEqual([28, 28]);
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
