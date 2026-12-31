// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, VueWrapper } from '@vue/test-utils';
import TitleBar from './TitleBar.vue';
import { resetUpdateStatus } from '@/lib/updateStatus';

let w: VueWrapper | null = null;
// The update control polls /api/update; answer idle so it stays hidden.
beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ state: 'idle' }) })));
});
afterEach(() => { w?.unmount(); w = null; resetUpdateStatus(); vi.unstubAllGlobals(); });

const base = { variant: 'main' as const, connected: true, ownerName: '', licenseUser: '', source: null };

describe('TitleBar', () => {
    it('shows the backend-disconnected text', () => {
        w = mount(TitleBar, { props: { ...base, connected: false } });
        expect(w.text()).toContain('後端未連線');
    });

    it('chart variant shows only the title', () => {
        w = mount(TitleBar, { props: { ...base, variant: 'chart', title: '圖表' } });
        expect(w.text()).toBe('圖表');
    });

    it('replay hint appears only while replaying', async () => {
        w = mount(TitleBar, { props: base });
        expect(w.find('[data-replay-hint]').exists()).toBe(false);
        await w.setProps({ source: { Mode: 'replay', File: 'a.pcapng', Done: 1, Total: 2, Finished: false, Err: '', Notice: '' } });
        expect(w.find('.mid [data-replay-hint]').text()).toContain('重播中：a.pcapng');
    });
});
