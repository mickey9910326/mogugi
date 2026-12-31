import { beforeEach, expect, it, vi } from 'vitest';

const stored: Record<string, unknown> = {};
vi.mock('@/lib/settingsStorage', () => ({
    loadSetting: (k: string, d: unknown, ok: (v: unknown) => boolean) => (ok(stored[k]) ? stored[k] : d),
    saveSetting: (k: string, v: unknown) => { stored[k] = v; },
}));
const load = async () => { vi.resetModules(); return import('./tabLabelMode'); };

beforeEach(() => { delete stored.tabPlace; });

it('has the tabs on top until told otherwise', async () => {
    expect((await load()).tabPlace.value).toBe('top');
});

it('remembers where the tabs are', async () => {
    (await load()).setTabPlace('left');
    expect((await load()).tabPlace.value).toBe('left');
});

it('ignores a place it does not know', async () => {
    stored.tabPlace = 'bottom';
    expect((await load()).tabPlace.value).toBe('top');
});
