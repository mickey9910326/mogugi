// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';

beforeEach(() => vi.resetModules());
// The first import compiles every tab, which takes long on a busy computer.
const SLOW = 60_000;

describe('tab registry', () => {
    it('has no overlay tab', async () => {
        const { TABS } = await import('./registry');
        expect(TABS.map(t => t.id)).not.toContain('overlay');
        expect(TABS.map(t => t.id)).toContain('battle');
    }, SLOW);

    it('orders drops then chat right after records', async () => {
        const { TABS } = await import('./registry');
        const ids = TABS.map(t => t.id);
        expect(ids.slice(0, 5)).toEqual(['battle', 'records', 'drops', 'chat', 'characters']);
        expect(TABS.find(t => t.id === 'equipment')!.label).toBe('裝備');
        expect(TABS.find(t => t.id === 'drops')!.label).toBe('掉落');
        expect(TABS.find(t => t.id === 'chat')!.label).toBe('訊息');
    }, SLOW);

    it('pins settings then about with their icons', async () => {
        const { PINNED_TABS } = await import('./registry');
        expect(PINNED_TABS.map(t => [t.id, t.icon])).toEqual([
            ['settings', 'mdi-cog-outline'], ['about', 'mdi-information-outline'],
        ]);
    }, SLOW);
});
