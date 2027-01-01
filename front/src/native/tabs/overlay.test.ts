// @ts-expect-error -- no node types here
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultOverlaySettings } from '@/lib/overlaySettings';
import { emptyNotice } from '@/lib/overlaySections';

const link = vi.hoisted(() => ({ views: new Map<string, () => unknown>(), acts: new Map<string, (a: never) => unknown>() }));
vi.mock('../prelude', () => ({ onHost: () => {} }));
vi.mock('../view', () => ({
    publish: (c: string, make: () => unknown) => { link.views.set(c, make); },
    onActions: (p: string, m: Record<string, (a: never) => unknown>) => { for (const [k, f] of Object.entries(m)) link.acts.set(k, f); },
    sendPending: () => {},
}));

/** The structs the windows read a view into; a value of another type is refused as a whole. */
const structs = new Map<string, Map<string, string>>();
for (const file of ['ui/tabs/overlay.slint', 'ui/overlay.slint']) {
    const code = (readFileSync(new URL(`../../../../native/${file}`, import.meta.url), 'utf8') as string).replace(/\/\/[^\n]*/g, '');
    for (const [, camel, name, body] of code.matchAll(/serde\(default([^\n]*)\n\s*export struct (\w+)\s*\{([^}]*)\}/g)) {
        structs.set(name, new Map(body.split(',').filter(x => x.includes(':')).map(x => {
            const [k, t] = x.split(':').map(y => y.trim());
            return [camel.includes('camelCase') ? k.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()) : k, t];
        })));
    }
}
function misfits(v: unknown, t: string, path: string): string[] {
    if (v === undefined) return [];
    if (t.startsWith('[')) return Array.isArray(v) ? v.flatMap((x, i) => misfits(x, t.slice(1, -1).trim(), `${path}[${i}]`)) : [`${path}: no list`];
    const fields = structs.get(t);
    if (fields) {
        if (v === null || typeof v !== 'object') return [`${path}: ${JSON.stringify(v)} for ${t}`];
        return Object.entries(v).flatMap(([k, x]) => (fields.has(k) ? misfits(x, fields.get(k)!, `${path}.${k}`) : [`${path}.${k}: not in ${t}`]));
    }
    const ok = t === 'string' ? typeof v === 'string' : t === 'bool' ? typeof v === 'boolean'
        : t === 'int' ? Number.isInteger(v) && Math.abs(v as number) < 2 ** 31 : Number.isFinite(v);
    return ok ? [] : [`${path}: ${JSON.stringify(v)} for ${t}`];
}
const VIEWS = {
    page: 'OsPage', bar: 'OsBar', general: 'OsGeneral', dps: 'OsDps', section: 'OsSection', picker: 'OsPicker', alerts: 'OsAlerts',
    export: 'OsExport', import: 'OsImport',
};
/** What the windows could not read; null as a whole view is its empty value. */
const check = () => Object.entries(VIEWS).flatMap(([c, t]) => {
    const v: unknown = JSON.parse(JSON.stringify(link.views.get(`overlay.${c}`)!() ?? null));
    return v === null ? [] : misfits(v, t, c);
});
const act = (name: string, arg?: unknown) => { link.acts.get(name)!(arg as never); };
type View = Record<string, never>;
const view = (c: string) => link.views.get(`overlay.${c}`)!() as View;

beforeAll(async () => {
    vi.stubGlobal('__host', { textWidth: (s: string) => s.length / 2, figureDrop: () => 0.1 });
    vi.stubGlobal('location', { hostname: 'mogugi.native', search: '' });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, json: async () => ({ models: [], ready: 0, total: 0, space: { clips: 1, clipBytes: 9, models: 9, runtime: 9 } }) }));
    vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak() {}, cancel() {}, addEventListener() {}, removeEventListener() {} });
    const { overlaySettings } = await import('@/desktop/overlay/overlayLink');
    const s = defaultOverlaySettings();
    s.ccSelf.items[0].notices = { gone: { ...emptyNotice(), text: true, voice: true, textLook: { px: 20, color: '#ff0000' } } };
    s.mechanics.safeRoom.voice = true;
    overlaySettings.value = s;
    const { overlay } = await import('./overlay');
    overlay(() => true, () => true);
});

describe('overlay settings views', () => {
    it('reads the structs', () => { expect(structs.get('OsReminder')?.get('ownColor')).toBe('bool'); });

    it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('page %i fits what the windows read', page => {
        act('page', page);
        expect(check()).toEqual([]);
        if (page === 10) act('addRule');
        if (page >= 2 && page <= 7) {
            for (const b of view('section').blocks as unknown as { items: { key: string }[] }[]) {
                for (const i of b.items) { act('item', [i.key, 'open']); expect(check()).toEqual([]); }
            }
        }
        expect(check()).toEqual([]);
    });

    it('a row shows its whole sentence; its words can be edited and put back', () => {
        act('page', 3);
        const item = (view('section').blocks as unknown as { items: { key: string }[] }[])[0].items[0];
        const key = `cc/ccSelf/${item.key}/gone`;
        act('toRow', ['text', key]);
        const row = () => (view('alerts').rows as unknown as { key: string; message: string; parts: { text: string; filled: boolean }[] }[]).find(r => r.key === key)!;
        const own = row().message;
        expect(own).toBe('{CC} 消失了');
        expect(row().parts.map(p => p.filled)).toEqual([true, false]);
        act('remind', [key, `insert=5:5:{名字}:${own}`]);
        expect(row().message).toBe('{CC} {名字}消失了');
        expect(row().parts.at(-1)).toEqual({ text: '消失了', filled: false });
        act('remind', [key, 'message=']);
        expect(row().message).toBe(own);
        expect(check()).toEqual([]);
    });

    it('自身 CC merged into 隊伍 CC is set on both pages and fades its own', () => {
        const at = (page: number) => { act('page', page); expect(check()).toEqual([]); const v = view('section') as unknown as { merge: number; faded: boolean }; return [v.merge, v.faded]; };
        expect([at(2), at(3), at(4)]).toEqual([[0, false], [1, false], [1, false]]);
        act('check', ['withSelf=', '1']);
        expect([at(2), at(3), at(4)]).toEqual([[0, false], [2, true], [2, false]]);
        expect((view('page') as unknown as { faded: number }).faded).toBe(3);
        act('page', 8);
        const row = (view('alerts').rows as unknown as { key: string; live: boolean; when: string }[]).find(r => r.key.startsWith('cc/ccSelf/'))!;
        expect([row.live, row.when.endsWith('（已併入隊伍 CC）')]).toEqual([false, true]);
        act('check', ['withSelf=', '0']);
        expect(at(3)).toEqual([1, false]);
        expect((view('page') as unknown as { faded: number }).faded).toBe(0);
    });

    it.each(['text', 'voice'])('links lead from an item to its %s row and back', way => {
        act('page', 3);
        const item = (view('section').blocks as unknown as { items: { key: string }[] }[])[0].items[0];
        const key = `cc/ccSelf/${item.key}/gone`;
        act('toRow', [way, key]);
        const row = () => (view('alerts').rows as unknown as { key: string; open: boolean; jump: boolean }[]).find(r => r.key === key);
        expect(row()).toMatchObject({ open: true, jump: true });
        expect(check()).toEqual([]);
        act('remind', [key, 'back']);
        expect(view('page').page).toBe(3);
        expect(check()).toEqual([]);
    });
});
