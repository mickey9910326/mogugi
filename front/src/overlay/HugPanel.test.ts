// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import HugPanel from './HugPanel.vue';

// happy-dom lays nothing out: each element's box comes from its data-box="left,width".
function layOut(scale = 1) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const [l, w] = (this.dataset.box ?? '100,300').split(',').map(Number);
        return { left: l * scale, right: (l + w) * scale, width: w * scale, top: 0, bottom: 0, height: 0, x: 0, y: 0 } as DOMRect;
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 300; } });
}
const tile = (l: number, w = 40) => `<div class="ov-tile" data-box="${l},${w}"></div>`;
const bg = (w: ReturnType<typeof mount>) => w.find('[data-panel-bg]');
const mountWith = (html: string, pad = 3) => mount(HugPanel, { props: { bg: 'rgba(1,2,3,0.5)', pad }, slots: { default: html } });

afterEach(() => { vi.restoreAllMocks(); });

describe('HugPanel', () => {
    it('ends at the rightmost tile, not at the frame edge, with the padding on every side', async () => {
        layOut();
        const w = mountWith(tile(100) + tile(146) + tile(100));
        await nextTick();
        const st = (bg(w).element as HTMLElement).style;
        expect(st.width).toBe('92px'); // 46 + 40 of tiles, 3 px on both sides
        expect([st.left, st.top, st.bottom]).toEqual(['-3px', '-3px', '-3px']);
    });

    it('covers content wider than the frame, and a title wider than the tiles', async () => {
        layOut();
        const wide = mountWith(tile(100) + tile(500), 0);
        const title = mountWith(tile(100) + '<div class="ov-title" data-box="100,90"></div>', 0);
        await nextTick();
        expect((bg(wide).element as HTMLElement).style.width).toBe('440px');
        expect((bg(title).element as HTMLElement).style.width).toBe('90px');
    });

    it('measures in stage units when the overlay is scaled', async () => {
        layOut(1.5);
        const w = mountWith(tile(100), 0);
        await nextTick();
        expect((bg(w).element as HTMLElement).style.width).toBe('40px');
    });

    it('draws nothing around no content', async () => {
        layOut();
        const w = mountWith('');
        await nextTick();
        expect(bg(w).exists()).toBe(false);
    });
});
