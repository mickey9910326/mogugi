// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { defineComponent } from 'vue';
import { mount } from '@vue/test-utils';
import { defaultOverlaySettings } from '@/lib/overlaySettings';
import { decodeShare, encodeShare } from '@/lib/overlayShareCodec';
import { REGIONS } from '@/lib/overlayShareMerge';

vi.mock('../../overlay/overlayLink', async () => (await import('./testSettings')).linkMock);
vi.mock('../../overlay/useOverlayState', async () => (await import('./testSettings')).stateMock);
import { custom, desktop, resetSettings, setLayouts, settings, use } from './testSettings';
import { useShareExport } from './useShareExport';
import { useShareImport } from './useShareImport';

const DPS = { enabled: true, anchor: 'tr' as const, x: -24, y: 24, width: 260, maxRows: 8 };
beforeEach(() => { resetSettings(); setLayouts({ dps: DPS }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('importing a share code', () => {
    let shared = '';
    beforeEach(async () => {
        const theirs = defaultOverlaySettings();
        theirs.scale = 130;
        shared = await encodeShare(theirs, { dps: { enabled: false, anchor: 'tl', x: 5, y: 6, width: 300, maxRows: 4 } });
    });
    const read = async (text = shared) => {
        const p = use(useShareImport);
        await p.parse(text);
        return p;
    };

    it('junk is refused, an empty box is no error', async () => {
        const p = await read('hello');
        expect([p.error.value, p.payload.value]).toEqual(['notShare', null]);
        await p.parse('  ');
        expect(p.error.value).toBeNull();
    });

    it('a valid code offers 9 regions, import on and position off', async () => {
        const p = await read();
        expect(REGIONS).toHaveLength(9);
        expect(p.importCount.value).toBe(9);
        expect(Object.values(p.picks)).toEqual(Array(9).fill({ import: true, position: false }));
    });

    it('a reset takes back what is picked, keeps the AI voice and the members, and can be undone', async () => {
        settings.value.scale = 130;
        settings.value.general.tenths = true;
        settings.value.ccSelf.items = [];
        settings.value.dpsLook.fpx = 20;
        settings.value.voice = { ...settings.value.voice, volume: 10, voiceName: 'Mei', own: { a: { rate: 1.5 } }, ai: { ...settings.value.voice.ai, on: true, model: 'matcha' } };
        settings.value.mechanics.safeRoom.sound = 'C:/a.wav';
        settings.value.members = [{ name: '甲', hide: ['all'] }] as never;
        const before = JSON.parse(JSON.stringify(settings.value));
        setLayouts({ dps: { enabled: false, anchor: 'tl', x: 5, y: 6, width: 300, maxRows: 4 } });
        const p = use(useShareImport);
        p.startReset();
        expect(p.importCount.value).toBe(9);
        p.picks.dps.import = false;
        p.onImportToggle('dps');
        p.apply();
        const fresh = defaultOverlaySettings();
        expect(settings.value).toMatchObject({ ...fresh, members: before.members, dpsLook: before.dpsLook, voice: { ...fresh.voice, ai: before.voice.ai } });
        expect([settings.value.general.tenths, settings.value.voice.own]).toEqual([undefined, undefined]);
        p.undo();
        expect(settings.value).toEqual(before);
        p.reset();
        expect(p.resetting.value).toBe(false);
    });

    it('only with everything reset does the overlay follow later defaults again, and not after an undo', () => {
        const p = use(useShareImport);
        const reset = (skip: () => void) => { p.startReset(); skip(); p.apply(); return custom.value; };
        expect(reset(() => { p.picks.dps.position = false; })).toBe(true);
        expect(reset(() => {})).toBe(false);
        custom.value = true;
        expect(reset(() => {})).toBe(false);
        p.undo();
        expect(custom.value).toBe(true);
    });

    it('a region left out loses its position; 通用 never gets one', async () => {
        const p = await read();
        p.setAll('position', true);
        expect([p.picks.dps.position, p.picks.general.position]).toEqual([true, false]);
        p.picks.dps.import = false;
        p.onImportToggle('dps');
        expect(p.picks.dps.position).toBe(false);
    });

    it('nothing picked applies nothing', async () => {
        const p = await read();
        p.setAll('import', false);
        p.apply();
        expect(p.applied.value).toBeNull();
        expect(desktop.replaceLayouts).not.toHaveBeenCalled();
    });

    it('sends the layouts before the settings; 復原 restores both', async () => {
        const p = await read();
        p.picks.dps.position = true;
        p.apply();
        expect(desktop.replaceLayouts.mock.invocationCallOrder[0]).toBeLessThan(desktop.updated.mock.invocationCallOrder[0]);
        expect(settings.value.scale).toBe(130);
        expect(p.applied.value).toEqual({ regions: 9, withPos: 1 });
        p.undo();
        expect(desktop.replaceLayouts.mock.calls[1][0].dps).toEqual(DPS);
        expect(settings.value.scale).toBe(100);
        expect(p.undone.value).toBe(true);
    });

    it('apply and undo never change the local members', async () => {
        const mine = [{ name: 'Me', all: true, ccParty: false, cooldown: true, playing: true }];
        settings.value.members = mine;
        const p = await read();
        p.apply();
        expect(settings.value.members).toEqual(mine);
        const edited = [{ ...mine[0], all: false }];
        settings.value = { ...settings.value, members: edited };
        p.undo();
        expect(settings.value.members).toEqual(edited);
    });

    it('a result that comes after a close is dropped', async () => {
        const p = use(useShareImport);
        const mine = p.claim();
        const reading = p.parse(shared, mine);
        p.reset();
        await reading;
        expect(p.current(mine)).toBe(false);
        expect(p.payload.value).toBeNull();
    });
});

describe('exporting a share code', () => {
    const page = () => {
        let p!: ReturnType<typeof useShareExport>;
        mount(defineComponent(() => { p = useShareExport(); return () => null; }));
        return p;
    };

    it('holds the settings and the layouts', async () => {
        settings.value.scale = 120;
        const p = page();
        await p.refresh();
        expect(await decodeShare(p.text.value)).toMatchObject({ ok: true, payload: { settings: { scale: 120 } } });
        expect(p.tooLong.value).toBe(false);
    });

    it('counts with a thousands separator and warns over the Discord limit', () => {
        const p = page();
        p.text.value = 'a'.repeat(2417);
        expect([p.count.value, p.tooLong.value]).toEqual(['2,417', true]);
    });

    it('shows 已複製 for 2 s, and not at all when the copy fails', async () => {
        vi.useFakeTimers();
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        const p = page();
        p.text.value = 'mogugi-overlay:1:abc';
        await p.copy();
        expect(writeText).toHaveBeenCalledWith('mogugi-overlay:1:abc');
        expect(p.copied.value).toBe(true);
        vi.advanceTimersByTime(2000);
        expect(p.copied.value).toBe(false);
        writeText.mockRejectedValue(new Error('denied'));
        await p.copy();
        expect(p.copied.value).toBe(false);
    });
});
