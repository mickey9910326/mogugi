// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h, nextTick, ref, watch } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

type Handler = (data: unknown) => void;
const bridge = vi.hoisted(() => ({ handlers: new Map<string, Handler[]>(), emitted: [] as { name: string; data: unknown }[] }));
vi.mock('@/lib/desktopBridge', () => ({
    onDesktopEvent: async (name: string, cb: Handler) => {
        bridge.handlers.set(name, [...(bridge.handlers.get(name) ?? []), cb]);
        return () => {};
    },
    emitDesktop: async (name: string, data?: unknown) => { bridge.emitted.push({ name, data }); },
}));
const sessionMock = vi.hoisted(() => ({
    created: 0, close: vi.fn(), opts: null as { url: string; onBattleBoundary?: (at: number, present?: string[]) => void; onSourceReset?: () => void } | null,
    inDungeon: null as unknown as { value: boolean },
    zoneAt: null as unknown as { value: number },
    source: null as unknown as { value: { Mode: string } | null },
}));
vi.mock('@/lib/backendSession', () => ({
    createBackendSession: (o: { url: string; onBattleBoundary?: (at: number, present?: string[]) => void; onSourceReset?: () => void }) => {
        sessionMock.opts = o;
        sessionMock.created++;
        sessionMock.inDungeon = ref(false);
        sessionMock.zoneAt = ref(0);
        sessionMock.source = ref(null);
        return { source: sessionMock.source, connect: vi.fn(), close: sessionMock.close, inDungeon: sessionMock.inDungeon, zoneAt: sessionMock.zoneAt };
    },
}));
vi.mock('@/lib/gameData', () => ({ loadNameMaps: async () => {} }));
vi.mock('@/lib/iconFallback', () => ({ installIconFallback: () => () => {} }));

import { actorManager, dcManager, ownerCharacterName, tuairim } from '@/store';
import { applyAlerts, useOverlayData, type AlertItem, type OverlayData } from './useOverlayData';
import type { AlertFire } from '@/lib/alertRules';
import type { AlertRule } from '@/lib/overlaySettings';
import { OV } from '@/lib/overlayProtocol';
import { appear, hit, cc, party, testSettings, BOSS_RACE } from './testSupport';
import { overlayWants } from '@/lib/overlayEvents';
import { BALL_ITEM, emptyNotice, type SectionId } from '@/lib/overlaySections';
import { eventIdEntityDown, type eventBase } from '@/protocols';

// sayAll is one call per tick; `say` records each line of it.
const speechMock = vi.hoisted(() => {
    const say = vi.fn();
    const lines: { text: string; over?: () => boolean }[] = [];
    return { say, lines, cancel: vi.fn(), sayAll: (l: { text: string; sound?: string; over?: () => boolean }[], v: unknown) => l.forEach(x => { lines.push(x); say(x.text, v, x.sound); }) };
});
const prepareMock = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => ({ clips: [], left: 1, ready: true })));
vi.mock('@/lib/voiceApi', async real => ({ ...await real<object>(), prepareVoice: prepareMock }));
vi.mock('./speechQueue', () => ({ createSpeechQueue: () => speechMock }));

// mogugi ships muted; here the voice is heard unless a test says otherwise.
const heard = (d: { voice?: object }) => ({ ...d, voice: { muted: false, ...d.voice } });
const fire = (name: string, data: unknown) => (bridge.handlers.get(name) ?? []).forEach(h => h(name === OV.settings ? heard(data as object) : data));
let w: VueWrapper | null = null;
let data: OverlayData;
const tilesOf = (sec: SectionId, key: string) => data.tiles.value[sec]?.get(key) ?? [];
const tilesJson = () => JSON.parse(JSON.stringify(Object.entries(data.tiles.value).map(([s, m]) => [s, [...m]])));

async function mountHook() {
    w = mount(defineComponent({ setup() { data = useOverlayData(); return () => h('div'); } }));
    await flushPromises();
    fire(OV.settings, testSettings());
}
const tick = async (ms = 500) => { await vi.advanceTimersByTimeAsync(ms); await nextTick(); };

beforeEach(() => {
    vi.useFakeTimers();
    bridge.handlers.clear();
    bridge.emitted.length = 0;
    sessionMock.created = 0;
    speechMock.say.mockClear();
    speechMock.lines.length = 0;
    actorManager.value.clear();
    actorManager.value.partyHistory.length = 0;
    for (const id of Object.keys(actorManager.value.entityMap)) delete actorManager.value.entityMap[id];
    dcManager.value.clear();
});
afterEach(() => { w?.unmount(); w = null; vi.useRealTimers(); });

// The desktop overlay keeps the present only; it must show the same.
describe.each([false, true])('useOverlayData, currentOnly %s', currentOnly => {
    beforeEach(() => { actorManager.value.currentOnly = currentOnly; });
    afterEach(() => { actorManager.value.currentOnly = false; });

    it('closes its socket on unmount', async () => {
        await mountHook();
        sessionMock.close.mockClear();
        w!.unmount();
        w = null;
        expect(sessionMock.close).toHaveBeenCalledTimes(1);
    });

    it('subscribes to the current battle, overlay scope', async () => {
        await mountHook();
        expect(sessionMock.opts!.url).toMatch(/\?history=current&scope=overlay$/);
    });

    it('ticks every 250 ms, and every 100 ms only while 0.1 s is on', async () => {
        await mountHook();
        const spy = vi.spyOn(Date, 'now');
        const runs = async (ms: number) => { spy.mockClear(); await tick(ms); return spy.mock.calls.length; };
        const slow = await runs(1000);
        const s = testSettings();
        s.general.tenths = true;
        fire(OV.settings, s);
        await nextTick();
        const fast = await runs(1000);
        expect(fast / slow).toBeCloseTo(2.5, 5);
        fire(OV.settings, testSettings());
        await nextTick();
        expect(await runs(1000)).toBe(slow);
        spy.mockRestore();
    });

    it('drops the previous battle on a boundary', async () => {
        await mountHook();
        appear('p1', 8001, 100, 'Alice');
        appear('b1', BOSS_RACE, 100);
        hit('p1', 'b1', 1000, 100);
        hit('p1', 'b1', 2000, 40);
        await tick();
        expect(data.dps.value.rows.map(r => r.total)).toEqual([140]);
        sessionMock.opts!.onBattleBoundary!(1500);
        await tick();
        expect(data.dps.value.rows.map(r => r.total)).toEqual([40]);
    });

    it('the meter lists self and roster members only; one who left the party mid-battle stays', async () => {
        await mountHook();
        appear('me', 8001, 100, 'Me');
        appear('p1', 8001, 100, 'Alice');
        appear('p2', 8001, 100, 'Bob');
        appear('x1', 8001, 100, 'Stranger');
        appear('b1', BOSS_RACE, 100);
        party(100, 'me', 'p1', 'p2');
        hit('me', 'b1', 1000, 10);
        hit('p1', 'b1', 1000, 20);
        hit('p2', 'b1', 1000, 30);
        hit('x1', 'b1', 1000, 99);
        party(1100, 'me', 'p1');
        await tick();
        expect(data.dps.value.rows.map(r => r.total).sort((a, b) => a - b)).toEqual([10, 20, 30]);
    });

    it('no party: the meter shows self only', async () => {
        await mountHook();
        appear('me', 8001, 100, 'Me');
        actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
        appear('x1', 8001, 100, 'Stranger');
        appear('b1', BOSS_RACE, 100);
        party(100);
        hit('me', 'b1', 1000, 10);
        hit('x1', 'b1', 1000, 99);
        await tick();
        expect(data.dps.value.rows.map(r => r.total)).toEqual([10]);
    });

    it('a boundary keeps a quiet present entity and drops one that is gone', async () => {
        await mountHook();
        appear('p1', 8001, 100, 'Alice');
        appear('p2', 8001, 100, 'Bob');
        hit('p2', 'p1', 1, 100);
        await tick();
        sessionMock.opts!.onBattleBoundary!(1500, ['p1']);
        expect(actorManager.value.entityMap['p1']).toBeDefined();
        expect(actorManager.value.entityMap['p2']).toBeUndefined();
    });

    it('shows the same view models from the filtered stream as from the full one', async () => {
        const e = (o: object) => o as unknown as eventBase;
        const noise = [
            { EventId: 7, At: 100, Id: 'p1', PocketType: 1, ItemId: 1, Color1: '#0', Color2: '#0', Color3: '#0' },
            { EventId: 10, At: 100, Id: 'p1' }, { EventId: 11, At: 100, Id: 'p1' },
            { EventId: 16, At: 100, Id: 'p1' }, { EventId: 24, At: 100, Id: 'p1' },
        ];
        const soon = 2_000_000_100;
        const stream = [
            { EventId: 14, At: 100, Id: 'p1', Name: 'Alice' },
            { EventId: 1, At: 100, Id: 'p1', Name: 'Alice', RaceId: 8001, Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: '' },
            { EventId: 1, At: 100, Id: 'p2', Name: 'Bob', RaceId: 8001, Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: '' },
            { EventId: 1, At: 100, Id: 'b1', Name: 'Boss', RaceId: BOSS_RACE, Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: '' },
            ...noise,
            { EventId: 20, At: 101, Id: 'b1', MaxLife: 1000 },
            { EventId: 3, At: 1000, Id: 'p1', TargetId: 'b1', SkillId: 10, Damage: 100, IsCritical: false, IsDelayed: false },
            { EventId: 3, At: 1001, Id: 'p2', TargetId: 'b1', SkillId: 10, Damage: 60, IsCritical: false, IsDelayed: false },
            { EventId: 4, At: 1000, Id: 'p2', CCId: 516, DisableAt: soon, AttackerId: '', Params: {} },
            { EventId: 4, At: 1000, Id: 'p1', CCId: 803, DisableAt: 0, AttackerId: 'p1', Params: {} },
            { EventId: 26, At: 1002, Id: 'b1', Life: 700 },
            { EventId: 17, At: 1003, Id: 'p1', SkillId: 10 },
        ];
        const run = async (list: object[]) => {
            vi.setSystemTime(2_000_000_000_000);
            actorManager.value.clear();
            dcManager.value.clear();
            await mountHook();
            list.forEach(x => actorManager.value.onEvent(e(x)));
            await tick();
            const out = JSON.parse(JSON.stringify({ dps: data.dps.value }));
            w!.unmount(); w = null;
            await mountHook();
            list.forEach(x => actorManager.value.onEvent(e(x)));
            await tick(250);
            out.tiles = tilesJson();
            return out;
        };
        const full = await run(stream);
        const filtered = await run(stream.filter(overlayWants));
        expect(full.dps.rows.length).toBe(2);
        expect(filtered).toEqual(full);
    });

    it('emits hello then get-state after registering listeners', async () => {
        await mountHook();
        expect(bridge.emitted.map(e => e.name)).toEqual(['overlay:hello', 'overlay:get-state']);
                expect(['overlay:settings', 'overlay:target', 'overlay:state'].every(n => bridge.handlers.has(n))).toBe(true);
    });

    it('normalizes an overlay:settings payload', async () => {
        await mountHook();
        fire('overlay:settings', { scale: 500, dpsLook: { font: 'l' } });
        expect(data.settings.value.scale).toBe(150);
        expect(data.settings.value.dpsLook.font).toBe('l');
        expect(data.settings.value.ccBoss.items.length).toBeGreaterThan(0);
    });

    it('builds tile maps from the section items of an overlay:settings payload', async () => {
        await mountHook();
        fire('overlay:settings', { ccBoss: { items: [{ id: 803 }, { id: 1164, enabled: false }] } });
        await tick(250);
        expect([...data.tiles.value.ccBoss.keys()]).toEqual(['803']);
        expect([...data.tiles.value.cooldown.keys()]).toEqual(['59005', '59143', '59123', '59163']);
    });

    it('ignores a non-OverlayState overlay:state', async () => {
        await mountHook();
        fire('overlay:state', { locked: 'yes' });
        expect(data.state.value).toBeNull();
        const s = { locked: false, hotkey: 'Ctrl+Alt+L', hotkeyError: '', licensed: true, elevated: true, elevateError: '', hidden: false, visibleHotkey: 'Ctrl+Alt+O', visibleHotkeyError: '', layout: {}, gameFound: true };
        fire('overlay:state', s);
        expect(data.state.value).toEqual(s);
    });

    describe('targets', () => {
        async function setup() {
            await mountHook();
            appear('p1', 8001, 100, 'Alice');
            appear('b1', BOSS_RACE, 100);
            appear('b2', BOSS_RACE, 200);
            appear('m1', 1, 100);
            hit('p1', 'b1', 1000, 100);
            hit('p1', 'b1', 1010, 100);
            hit('p1', 'm1', 1020, 300);
        }

        it('falls back to latest boss without announcement', async () => {
            await setup();
            hit('p1', 'b2', 1030, 50);
            await tick();
            expect(data.dps.value.rows.map(r => r.total)).toEqual([50]);
            expect(data.dps.value.boss?.name).toBeTruthy();
        });

        it('uses all targets after overlay:target with an empty id', async () => {
            await setup();
            fire('overlay:target', { targetId: '' });
            await tick();
            expect(data.dps.value.rows.map(r => r.total)).toEqual([500]);
            fire('overlay:target', { targetId: 'b1' });
            await tick();
            expect(data.dps.value.rows.map(r => r.total)).toEqual([200]);
        });
    });

    describe('cc overlay', () => {
        it('lists the party roster, damage or not; a stranger who hits is not a teammate', async () => {
            await mountHook();
            appear('p1', 8001, 100, 'Alice');
            appear('p2', 8001, 100, 'Bob');
            appear('b1', BOSS_RACE, 100);
            party(100, 'p2');
            fire('overlay:settings', { ccParty: { items: [{ id: 680 }] } });
            hit('p1', 'b1', 1000, 100);
            cc('p1', 680, 1000, Date.now() / 1000 + 100);
            cc('p2', 680, 1000, Date.now() / 1000 + 100);
            await tick(250);
            expect(tilesOf('ccParty', '680').map(t => [t.holderId, t.label])).toEqual([['p2', 'Bob']]);
        });

        it('without a party nobody else is a teammate', async () => {
            await mountHook();
            appear('p2', 8001, 100, 'Bob');
            appear('b1', BOSS_RACE, 100);
            fire('overlay:settings', { ccParty: { items: [{ id: 680 }] } });
            hit('p2', 'b1', 1001, 100);
            cc('p2', 680, 1000, Date.now() / 1000 + 100);
            await tick(250);
            expect(tilesOf('ccParty', '680')).toEqual([]);
        });

        it('a member who leaves the party drops off', async () => {
            await mountHook();
            appear('p2', 8001, 100, 'Bob');
            party(100, 'p2');
            fire('overlay:settings', { ccParty: { items: [{ id: 680 }] } });
            cc('p2', 680, 1000, Date.now() / 1000 + 100);
            await tick(250);
            expect(tilesOf('ccParty', '680').length).toBe(1);
            party(200);
            await tick(250);
            expect(tilesOf('ccParty', '680')).toEqual([]);
        });

        it('a member never seen still gets a holder, under the roster name', async () => {
            await mountHook();
            party(100, 'p9');
            fire('overlay:settings', { ccParty: { items: [{ id: 680 }] } });
            await tick(250);
            expect(actorManager.value.entityMap['p9']?.name).toBe('n:p9');
        });

        it('a boss CC near its end is warn; once the boss is down an absent item has no tile', async () => {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            const now = Date.now() / 1000;
            // The latest boss to appear is the one watched.
            appear('b9', BOSS_RACE, now - 10);
            cc('b9', 1164, now - 5, now + 20);
            await tick(250);
            expect(data.bossAlive.value).toBe(true);
            expect(tilesOf('ccBoss', '1164').map(t => t.state)).toEqual(['warn']);
            expect(tilesOf('ccBoss', '1165').map(t => t.state)).toEqual(['gone']);
            actorManager.value.onEvent({ EventId: eventIdEntityDown, At: now, Id: 'b9' } as unknown as eventBase);
            await tick(250);
            expect(data.bossAlive.value).toBe(false);
            expect(tilesOf('ccBoss', '1165')).toEqual([]);
        });

        it('own CCs count as gone only inside a dungeon', async () => {
            await mountHook();
            appear('me', 8001, 100, 'Me');
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            await tick(250);
            expect(tilesOf('ccSelf', '680')).toEqual([]);
            sessionMock.inDungeon.value = true;
            await tick(250);
            expect(data.inDungeon.value).toBe(true);
            expect(tilesOf('ccSelf', '680').map(t => [t.holderId, t.state])).toEqual([['me', 'gone']]);
        });

        it('does not replace the view model when nothing changed', async () => {
            await mountHook();
            appear('b1', BOSS_RACE, 100);
            let n = 0;
            watch(() => data.tiles.value, () => { n++; });
            await tick(250);
            const after = n;
            await tick(250);
            await tick(250);
            expect(n).toBe(after);
        });
    });

    it('dps view model is not replaced when nothing changed', async () => {
        await mountHook();
        appear('p1', 8001, 100, 'Alice');
        appear('b1', BOSS_RACE, 100);
        hit('p1', 'b1', 1000, 100);
        await tick();
        let n = 0;
        watch(() => data.dps.value, () => { n++; });
        await tick();
        await tick();
        expect(n).toBe(0);
    });

    it('opens one session for all four components', async () => {
        await mountHook();
        expect(sessionMock.created).toBe(1);
    });

    describe('alerts and cooldown', () => {
        const settingsWith = (voice: object = {}) => ({
            rules: [{
                id: 'r1', enabled: true, kind: 'countdown', target: 'self', ccId: 680, times: [25], every: 30,
                conds: [], join: 'and', text: true, textMessage: '{CC} {秒}', voice: true, voiceMessage: '', textKeep: 5, loud: false, dungeonOnly: false,
                dismiss: { condFails: false, ccEnds: false, replaced: false },
            }],
            voice,
        });

        // The alerts component is off by default; turn it on.
        const alertsOn = () => fire('overlay:state', {
            locked: true, hotkey: 'Ctrl+Alt+L', hotkeyError: '', licensed: true, elevated: true, elevateError: '',
            hidden: false, visibleHotkey: 'Ctrl+Alt+O', visibleHotkeyError: '', gameFound: true,
            layout: { alerts: { enabled: true, anchor: 'center', x: 0, y: -170, width: 320, maxRows: 4 } },
        });

        async function prelude(voice: object = {}) {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            appear('me', 8001, 100, 'Me');
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            alertsOn();
            fire('overlay:settings', settingsWith(voice));
            cc('me', 680, 1000, Date.now() / 1000 + 26);
            await tick(250);
            expect(data.alerts.value).toEqual([]);
        }

        it('adds an alert when the countdown crosses 25 s, speaks it, and expires it after 5 s', async () => {
            await prelude();
            await tick(1000);
            expect(data.alerts.value.map(a => a.text)).toEqual([expect.stringContaining('25')]);
            expect(speechMock.say).toHaveBeenCalledTimes(1);
            await tick(5000);
            expect(data.alerts.value).toEqual([]);
        });

        it('keeps a text alert for the rule textKeep seconds', async () => {
            await prelude();
            fire('overlay:settings', { rules: [{ ...settingsWith().rules[0], textKeep: 12 }] });
            await tick(1000);
            expect(data.alerts.value).toHaveLength(1);
            await tick(10000);
            expect(data.alerts.value).toHaveLength(1);
            await tick(2000);
            expect(data.alerts.value).toEqual([]);
        });

        it.each([true, false])('a CC item shows and speaks its own reminder (in a dungeon: %s)', async inDungeon => {
            await prelude();
            sessionMock.inDungeon.value = inDungeon;
            const way = { text: true, voice: true, textMessage: '', voiceMessage: '', sound: '' };
            fire('overlay:settings', { rules: [], alerts: { keep: 3 }, ccSelf: { items: [{ id: 680, label: '戰場', warnSec: 25, notices: { warn: way } }] } });
            await tick(1000);
            expect(data.alerts.value.map(a => a.text)).toEqual(inDungeon ? [expect.stringContaining('剩 25 秒')] : []);
            expect(speechMock.say.mock.calls.map(c => c[0])).toEqual(inDungeon ? ['戰場 25 秒'] : []);
            await tick(3000);
            expect(data.alerts.value).toEqual([]);
        });

        it('speaks the voice message while showing the text message', async () => {
            await prelude();
            fire('overlay:settings', { rules: [{ ...settingsWith().rules[0], textMessage: 'T', voiceMessage: 'V{秒}' }] });
            await tick(1000);
            expect(data.alerts.value.map(a => a.text)).toEqual(['T']);
            expect(speechMock.say.mock.calls[0][0]).toBe('V25');
        });

        it('muted does not speak but still shows text', async () => {
            await prelude({ muted: true });
            await tick(1000);
            expect(data.alerts.value).toHaveLength(1);
            expect(speechMock.say).not.toHaveBeenCalled();
        });

        it('the alerts component switched off shows no text but still speaks', async () => {
            await prelude();
            fire('overlay:state', {
                locked: true, hotkey: 'Ctrl+Alt+L', hotkeyError: '', licensed: true, elevated: true, elevateError: '',
                hidden: false, visibleHotkey: 'Ctrl+Alt+O', visibleHotkeyError: '', gameFound: true,
                layout: { alerts: { enabled: false, anchor: 'center', x: 0, y: -170, width: 320, maxRows: 4 } },
            });
            await tick(1000);
            expect(data.alerts.value).toEqual([]);
            expect(speechMock.say).toHaveBeenCalledTimes(1);
        });

        it('a dungeon-only rule speaks in a dungeon only, and does not catch up', async () => {
            await prelude();
            fire('overlay:settings', { rules: [{ ...settingsWith().rules[0], dungeonOnly: true }] });
            await tick(1000);
            expect(speechMock.say).not.toHaveBeenCalled();
            sessionMock.inDungeon.value = true;
            await tick(1000);
            expect(speechMock.say).not.toHaveBeenCalled();
        });

        it('a dungeon-only rule fires inside, with its sound', async () => {
            await prelude();
            // No boss: the dead-boss gate must not apply.
            for (const id of Object.keys(actorManager.value.entityMap)) if (id !== 'me') delete actorManager.value.entityMap[id];
            sessionMock.inDungeon.value = true;
            fire('overlay:settings', { rules: [{ ...settingsWith().rules[0], dungeonOnly: true, sound: 'C:/a.wav' }] });
            await tick(1000);
            expect(speechMock.say.mock.calls.map(c => c[2])).toEqual(['C:/a.wav']);
        });

        it.each([true, false])('after the boss dies (in a dungeon: %s) its rules stay quiet, the rest only outside', async inDungeon => {
            await prelude();
            sessionMock.inDungeon.value = inDungeon;
            const now = Date.now() / 1000;
            appear('bDead', BOSS_RACE, now);
            const r = settingsWith().rules[0];
            fire('overlay:settings', { rules: [r, { ...r, id: 'r2', target: 'boss' }] });
            cc('bDead', 680, now, now + 26);
            actorManager.value.onEvent({ EventId: eventIdEntityDown, At: now, Id: 'bDead' } as unknown as eventBase);
            await tick(1500);
            expect(data.alerts.value.map(a => a.ruleId)).toEqual(inDungeon ? [] : ['r1']);
        });

        it('a dead boss selected in the main window does not silence the fight with the next one', async () => {
            await prelude();
            sessionMock.inDungeon.value = true;
            const now = Date.now() / 1000;
            appear('bDead', BOSS_RACE, now - 60);
            actorManager.value.onEvent({ EventId: eventIdEntityDown, At: now - 30, Id: 'bDead' } as unknown as eventBase);
            appear('bNext', BOSS_RACE, now);
            fire('overlay:target', { targetId: 'bDead' });
            await tick(1000);
            expect(speechMock.say).toHaveBeenCalledTimes(1);
        });

        it('a rule with text off adds no alert but still speaks', async () => {
            await prelude();
            fire('overlay:settings', { rules: [{ ...settingsWith().rules[0], text: false }] });
            await tick(1000);
            expect(data.alerts.value).toEqual([]);
            expect(speechMock.say).toHaveBeenCalledTimes(1);
        });

        it('a time jump over several thresholds keeps only the lowest sec', async () => {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            appear('me', 8001, 100, 'Me');
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            alertsOn();
            fire('overlay:settings', { rules: [{ ...settingsWith().rules[0], times: [25, 10, 5] }] });
            cc('me', 680, 1000, Date.now() / 1000 + 30);
            await tick(250);
            vi.setSystemTime(Date.now() + 26_000);
            await tick(250);
            expect(data.alerts.value).toHaveLength(1);
            // The 5 s point is reached late, so it says what is really left.
            expect(data.alerts.value[0].text).toContain('4');
            expect(speechMock.say).toHaveBeenCalledTimes(1);
        });

        it('lists cooldown rows with the owner marked', async () => {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            appear('me', 8001, 100, 'Me');
            appear('b1', BOSS_RACE, 100);
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            const now = Date.now() / 1000;
            actorManager.value.onEvent({
                EventId: 4, At: now - 100, Id: 'b1', CCId: 803, DisableAt: now - 40, AttackerId: 'me', Params: {},
            } as unknown as eventBase);
            await tick(250);
            expect(tilesOf('cooldown', '59005').map(t => [t.holderId, t.isSelf])).toEqual([['me', true]]);
        });

        it('shows a puppet CC on the puppeteer row', async () => {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            appear('me', 8001, 100, 'Me');
            appear('b1', BOSS_RACE, 100);
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            actorManager.value.onEvent({
                EventId: 1, At: 100, Id: 'pup', Name: 'pup', RaceId: 990211, Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: 'me',
            } as unknown as eventBase);
            const now = Date.now() / 1000;
            actorManager.value.onEvent({
                EventId: 4, At: now - 100, Id: 'b1', CCId: 803, DisableAt: now - 40, AttackerId: 'pup', Params: {},
            } as unknown as eventBase);
            await tick(250);
            expect(tilesOf('cooldown', '59005').map(t => [t.holderId, t.isSelf])).toEqual([['me', true]]);
        });

        it('a replay source shows and fires nothing; back to live shows again', async () => {
            await prelude();
            sessionMock.source.value = { Mode: 'replay' };
            // A boss newer than any other test's, so it is the one watched.
            appear('bReplay', BOSS_RACE, Date.now() / 1000);
            hit('me', 'bReplay', Date.now() / 1000, 100);
            await tick(1000);
            expect(data.replaying.value).toBe(true);
            expect(data.alerts.value).toEqual([]);
            expect(speechMock.say).not.toHaveBeenCalled();
            expect(data.dps.value.rows).toEqual([]);
            expect(Object.values(data.tiles.value).every(m => m.size === 0)).toBe(true);
            sessionMock.source.value = { Mode: 'live' };
            sessionMock.opts!.onSourceReset!();
            await tick(250);
            expect(data.replaying.value).toBe(false);
            expect(data.dps.value.rows.map(r => r.total)).toEqual([100]);
        });

        it('lets go of the casts the trackers have read', async () => {
            await mountHook();
            appear('b1', BOSS_RACE, 100);
            for (let i = 0; i < 3; i++) cc('b1', 803, 100 + i * 20, 160 + i * 40);
            await tick();
            expect(actorManager.value.entityMap.b1.casts.length).toBe(currentOnly ? 0 : 3);
        });

        it('a CC cast seen only during a replay never starts a cooldown back in live', async () => {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            appear('me', 8001, 100, 'Me');
            appear('b1', BOSS_RACE, 100);
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            await tick(250);
            sessionMock.source.value = { Mode: 'replay' };
            const now = Date.now() / 1000;
            const cast = (At: number) => actorManager.value.onEvent({
                EventId: 4, At, Id: 'b1', CCId: 803, DisableAt: At + 60, AttackerId: 'me', Params: {},
            } as unknown as eventBase);
            cast(now - 10);
            await tick(250);
            // Arrives after the last replay tick, before the switch.
            cast(now - 5);
            actorManager.value.clear();
            sessionMock.source.value = { Mode: 'live' };
            sessionMock.opts!.onSourceReset!();
            await tick(250);
            expect(tilesOf('cooldown', '59005')).toEqual([]);
        });

        it('a source reset drops the cooldown rows from before', async () => {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            appear('me', 8001, 100, 'Me');
            appear('b1', BOSS_RACE, 100);
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            const now = Date.now() / 1000;
            actorManager.value.onEvent({
                EventId: 4, At: now - 100, Id: 'b1', CCId: 803, DisableAt: now - 40, AttackerId: 'me', Params: {},
            } as unknown as eventBase);
            await tick(250);
            expect(tilesOf('cooldown', '59005').map(t => t.holderId)).toEqual(['me']);
            // The new source re-sends the same player with no casts.
            actorManager.value.clear();
            sessionMock.opts!.onSourceReset!();
            appear('me', 8001, 100, 'Me');
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            await tick(250);
            expect(tilesOf('cooldown', '59005')).toEqual([]);
        });
    });

    describe('member filter', () => {
        const member = (name: string, over: object = {}) => ({ name, all: true, ccParty: true, cooldown: true, playing: true, ...over });
        const cast = (who: string, At: number) => actorManager.value.onEvent({
            EventId: 4, At: At - 100, Id: who === 'me' ? 'b1' : 'bF', CCId: 803, DisableAt: At - 40, AttackerId: who, Params: {},
        } as unknown as eventBase);

        async function setup() {
            vi.setSystemTime(2_000_000_000_000);
            await mountHook();
            ownerCharacterName.value = 'MeChar';
            appear('me', 8001, 100, 'Me');
            actorManager.value.onEvent({ EventId: 14, At: 100, Id: 'me', Name: 'Me' } as unknown as eventBase);
            appear('p1', 8001, 100, 'Alice');
            appear('p2', 8001, 100, 'Bob');
            appear('b1', BOSS_RACE, 100);
            // Newer than any other test's boss, so it is the one watched.
            appear('bF', BOSS_RACE, Date.now() / 1000 + 5000);
            party(100, 'me', 'p1', 'p2');
            await tick(1000);
            return Date.now() / 1000;
        }
        afterEach(() => { ownerCharacterName.value = ''; });

        it('演奏中 follows its own flag, not 整體', async () => {
            const now = await setup();
            const s = testSettings();
            s.members = [member('n:p1', { all: false }), member('n:p2', { playing: false })];
            fire(OV.settings, s);
            for (const Id of ['p1', 'p2']) {
                actorManager.value.onEvent({ EventId: 47, At: Math.floor(now), Id, SkillId: 10003, Ms: Date.now() } as unknown as eventBase);
            }
            await tick(250);
            expect(tilesOf('burst', '900207').map(t => t.holderId)).toEqual(['p1']);
        });

        it('hides an all:false member from the meter rows and the party total', async () => {
            await setup();
            const t = Date.now() / 1000 + 5000;
            hit('p1', 'bF', t, 20);
            hit('p1', 'bF', t + 10, 20);
            hit('p2', 'bF', t + 20, 30);
            await tick(1000);
            fire('overlay:settings', { members: [member('n:p2', { all: false })] });
            await tick(1000);
            expect(data.dps.value.rows.map(r => r.total)).toEqual([40]);
            // Only p1's 40 damage over p1's 10 s; p2's hit must not count or stretch the fight.
            expect(data.dps.value.partyDps).toBeCloseTo(4);
        });

        it('a member who left the party mid-battle stays hidden', async () => {
            await setup();
            hit('p1', 'bF', Date.now() / 1000 + 5000, 20);
            hit('p2', 'bF', Date.now() / 1000 + 5000, 30);
            party(200, 'me', 'p1');
            await tick(1000);
            // Control: with no filter the member who left still shows.
            expect(data.dps.value.rows.map(r => r.total).sort((x, y) => x - y)).toEqual([20, 30]);
            fire('overlay:settings', { members: [member('n:p2', { all: false })] });
            await tick(1000);
            expect(data.dps.value.rows.map(r => r.total)).toEqual([20]);
        });

        it('ccParty:false drops the holder from the party section only', async () => {
            const now = await setup();
            fire('overlay:settings', { ccParty: { items: [{ id: 680 }] }, members: [member('n:p1', { ccParty: false })] });
            cc('p1', 680, 1000, now + 100);
            cc('p2', 680, 1000, now + 100);
            cast('p1', now);
            await tick(250);
            expect(tilesOf('ccParty', '680').map(t => t.holderId)).toEqual(['p2']);
            expect(tilesOf('cooldown', '59005').map(t => t.holderId)).toContain('p1');
        });

        it('withSelf puts oneself first among the party and empties ccSelf', async () => {
            const now = await setup();
            sessionMock.inDungeon.value = true;
            fire('overlay:settings', { ccParty: { withSelf: true, items: [{ id: 680 }] } });
            cc('p1', 680, 1000, now + 100);
            cc('me', 680, 1000, now + 100);
            await tick(250);
            expect(tilesOf('ccParty', '680').map(t => [t.holderId, t.isSelf])).toEqual([['me', true], ['p1', false], ['p2', false]]);
            expect(tilesOf('ccSelf', '680')).toEqual([]);
            fire('overlay:settings', { ccParty: { withSelf: true, items: [{ id: 680 }] }, members: [member('MeChar', { ccParty: false })] });
            await tick(250);
            expect(tilesOf('ccParty', '680').map(t => t.holderId)).toEqual(['p1', 'p2']);
        });

        it('withSelf shows oneself without a party too', async () => {
            const now = await setup();
            party(200);
            fire('overlay:settings', { ccParty: { withSelf: true, items: [{ id: 680 }] } });
            cc('me', 680, 1000, now + 100);
            await tick(250);
            expect(tilesOf('ccParty', '680').map(t => t.holderId)).toEqual(['me']);
        });

        it('cooldown:false drops the member from the cooldown section only', async () => {
            const now = await setup();
            fire('overlay:settings', { ccParty: { items: [{ id: 680 }] }, members: [member('n:p1', { cooldown: false })] });
            cc('p1', 680, 1000, now + 100);
            cast('p1', now);
            cast('me', now);
            await tick(250);
            const holders = tilesOf('cooldown', '59005').map(t => t.holderId);
            expect(holders).toContain('me');
            expect(holders).not.toContain('p1');
            expect(tilesOf('ccParty', '680').map(t => t.holderId)).toContain('p1');
        });

        it('all:false for self (by character name) hides the meter and cooldown, keeps ccSelf', async () => {
            const now = await setup();
            sessionMock.inDungeon.value = true;
            fire('overlay:settings', { members: [member('MeChar', { all: false })] });
            hit('me', 'bF', Date.now() / 1000 + 5000, 10);
            hit('p1', 'bF', Date.now() / 1000 + 5000, 20);
            cast('me', now);
            await tick(1000);
            expect(data.dps.value.rows.map(r => r.total)).toEqual([20]);
            expect(tilesOf('cooldown', '59005').map(t => t.holderId)).not.toContain('me');
            expect(tilesOf('ccSelf', '680').map(t => t.holderId)).toEqual(['me']);
        });

        it('a party alert rule fires nothing for an all:false member', async () => {
            const now = await setup();
            fire('overlay:state', {
                locked: true, hotkey: 'Ctrl+Alt+L', hotkeyError: '', licensed: true, elevated: true, elevateError: '',
                hidden: false, visibleHotkey: 'Ctrl+Alt+O', visibleHotkeyError: '', gameFound: true,
                layout: { alerts: { enabled: true, anchor: 'center', x: 0, y: -170, width: 320, maxRows: 4 } },
            });
            fire('overlay:settings', {
                members: [member('n:p1', { all: false })],
                rules: [{
                    id: 'r1', enabled: true, kind: 'countdown', target: 'party', ccId: 680, times: [25], every: 30,
                    conds: [], join: 'and', text: true, textMessage: '{CC} {秒}', voice: true, voiceMessage: '', textKeep: 5, loud: false, dungeonOnly: false,
                    dismiss: { condFails: false, ccEnds: false, replaced: false },
                }],
            });
            cc('p1', 680, 1000, now + 26);
            cc('p2', 680, 1000, now + 26);
            await tick(250);
            await tick(1000);
            expect(data.alerts.value.map(a => a.actorId)).toEqual(['p2']);
        });

        it('two members sharing a name are both hidden', async () => {
            await setup();
            actorManager.value.partyHistory.length = 0;
            actorManager.value.partyHistory.push({ At: 200, Members: [{ Id: 'p1', Name: 'n:dup' }, { Id: 'p2', Name: 'n:dup' }] });
            hit('me', 'bF', Date.now() / 1000 + 5000, 10);
            hit('p1', 'bF', Date.now() / 1000 + 5000, 20);
            hit('p2', 'bF', Date.now() / 1000 + 5000, 30);
            await tick(1000);
            fire('overlay:settings', { members: [member('n:dup', { all: false })] });
            await tick(1000);
            expect(data.dps.value.rows.map(r => r.total)).toEqual([10]);
        });
    });
});

describe('applyAlerts', () => {
    const base: AlertRule = {
        id: 'r1', enabled: true, kind: 'countdown', target: 'self', ccId: 680, times: [25], every: 30,
        conds: [{ mode: 'absent', ccId: 1 }], join: 'and', text: true, textMessage: '', voice: false, voiceMessage: '', textKeep: 5, loud: false, dungeonOnly: true, sound: '',
        dismiss: { condFails: false, ccEnds: false, replaced: false },
    };
    const item = (key: number, p: Partial<AlertItem> = {}): AlertItem => ({
        key, text: `t${key}`, at: 1000, ruleId: 'r1', actorId: 'me', castKey: 'r1:me:130', expireAt: 6000, ...p,
    });
    const fireOf = (p: Partial<AlertFire> = {}): AlertFire => ({
        ruleId: 'r1', actorId: 'me', sec: 25, text: 'new', voiceText: 'new', voice: false, showText: true, loud: false, sound: '', castKey: 'r1:me:130', ...p,
    });
    const live = { holding: new Set(['r1:me']), ccLive: new Set(['r1:me:130']) };
    const run = (items: AlertItem[], o: { rules?: AlertRule[]; step?: typeof live; now?: number; fires?: AlertFire[] } = {}) => {
        let k = 100;
        return applyAlerts({
            items, fires: o.fires ?? [], rules: o.rules ?? [base], step: o.step ?? live, nowMs: o.now ?? 2000, nextKey: () => ++k,
        });
    };
    const keys = (xs: AlertItem[]) => xs.map(x => x.key);

    it('returns the same array when nothing changed', () => {
        const items = [item(1)];
        expect(run(items)).toBe(items);
    });

    it('adds a fired alert that lives textKeep seconds', () => {
        const out = run([], { rules: [{ ...base, textKeep: 8 }], fires: [fireOf()] });
        expect(out).toEqual([{ key: 101, text: 'new', at: 2000, ruleId: 'r1', actorId: 'me', castKey: 'r1:me:130', expireAt: 10000, loud: false }]);
    });

    it('skips fires whose text is off', () => {
        expect(run([], { fires: [fireOf({ showText: false })] })).toEqual([]);
    });

    it('removes an alert once its time is up', () => {
        const items = [item(1, { expireAt: 2000 }), item(2, { expireAt: 2001 })];
        expect(keys(run(items, { now: 2000 }))).toEqual([2]);
    });

    it('condFails removes an alert when the group no longer holds', () => {
        const rules = [{ ...base, dismiss: { ...base.dismiss, condFails: true } }];
        const gone = { holding: new Set<string>(), ccLive: live.ccLive };
        expect(run([item(1)], { rules, step: gone })).toEqual([]);
        expect(keys(run([item(1)], { rules, step: live }))).toEqual([1]);
    });

    it('condFails without conditions never dismisses', () => {
        const rules = [{ ...base, conds: [], dismiss: { ...base.dismiss, condFails: true } }];
        const gone = { holding: new Set<string>(), ccLive: live.ccLive };
        expect(keys(run([item(1)], { rules, step: gone }))).toEqual([1]);
    });

    it('without the flag a failing condition keeps the alert', () => {
        const gone = { holding: new Set<string>(), ccLive: live.ccLive };
        expect(keys(run([item(1)], { step: gone }))).toEqual([1]);
    });

    it('ccEnds removes an alert when its cast is gone or replaced by a new one', () => {
        const rules = [{ ...base, dismiss: { ...base.dismiss, ccEnds: true } }];
        expect(run([item(1)], { rules, step: { holding: live.holding, ccLive: new Set() } })).toEqual([]);
        expect(run([item(1)], { rules, step: { holding: live.holding, ccLive: new Set(['r1:me:200']) } })).toEqual([]);
        expect(keys(run([item(1)], { rules }))).toEqual([1]);
    });

    it('ccEnds is ignored for a periodic rule', () => {
        const rules = [{ ...base, kind: 'periodic' as const, dismiss: { ...base.dismiss, ccEnds: true } }];
        const none = { holding: live.holding, ccLive: new Set<string>() };
        expect(keys(run([item(1, { castKey: '' })], { rules, step: none }))).toEqual([1]);
    });

    it('replaced removes older alerts of the same rule and actor only', () => {
        const rules = [{ ...base, dismiss: { ...base.dismiss, replaced: true } }];
        const items = [item(1), item(2, { actorId: 'p1' }), item(3, { ruleId: 'r2' })];
        const out = run(items, { rules: [...rules, { ...base, id: 'r2' }], fires: [fireOf()] });
        expect(keys(out)).toEqual([2, 3, 101]);
    });

    it('without replaced both alerts stay', () => {
        expect(keys(run([item(1)], { fires: [fireOf()] }))).toEqual([1, 101]);
    });

    it('an alert for a deleted rule lives out its time', () => {
        expect(keys(run([item(1)], { rules: [] }))).toEqual([1]);
    });
});

describe('useOverlayData, casts and mechanics', () => {
    const ev = (e: object) => actorManager.value.onEvent(e as unknown as eventBase);
    const room = () => tilesOf('misc', '907622');
    const me = (At: number) => ev({ EventId: 14, At, Id: 'me', Name: 'Me' });
    const burstOn = () => {
        const s = testSettings();
        for (const i of s.burst.items) i.enabled = true;
        fire(OV.settings, s);
    };
    const cast = (Id: string, SkillId: number) => ev({ EventId: 47, At: Math.floor(Date.now() / 1000), Id, SkillId, Ms: Date.now() });
    beforeEach(() => vi.setSystemTime(1_000_000_000));

    it('counts 演奏中 in its own tile, also while the last 戰吼 still runs', async () => {
        await mountHook();
        burstOn();
        appear('me', 8001, 100);
        me(100);
        cast('me', 10003);
        await tick(250);
        expect(tilesOf('burst', '900207')).toMatchObject([{ state: 'casting', sec: '10', label: 'n:me', isSelf: true, faint: true }]);
        expect(tilesOf('burst', '900206')).toEqual([]);
        await tick(10_000);
        ev({ EventId: 25, At: Math.floor(Date.now() / 1000), Id: 'me', Targets: ['me'], Stop: false });
        await tick(250);
        expect(tilesOf('burst', '900206')).toMatchObject([{ state: 'warn', tone: '#5cc26a' }]);
        expect(tilesOf('burst', '900207')).toMatchObject([{ state: 'ok', sec: '10', tone: '#5cc26a' }]);
        await tick(5000);
        cast('me', 10003);
        await tick(250);
        expect(tilesOf('burst', '900206')).toMatchObject([{ state: 'warn' }]);
        expect(tilesOf('burst', '900207')).toMatchObject([{ state: 'casting' }]);
    });

    it('shows every 爆發提示 item in a dungeon, in the colour of its state', async () => {
        await mountHook();
        burstOn();
        appear('me', 8001, 100);
        me(100);
        await tick(250);
        expect(tilesOf('burst', '516')).toEqual([]);
        sessionMock.inDungeon.value = true;
        await tick(250);
        for (const id of ['516', '900206', '803', '900207']) expect(tilesOf('burst', id)).toMatchObject([{ state: 'gone', tone: '#8a93a0' }]);
        const s = testSettings();
        Object.assign(s.burst.items.find(i => i.id === 900207)!, { tones: { cast: '#112233' } });
        s.burst.items.find(i => i.id === 516)!.noneOff = true;
        fire(OV.settings, s);
        cast('me', 10003);
        await tick(250);
        expect(tilesOf('burst', '900207')).toMatchObject([{ state: 'casting', tone: '#112233' }]);
        expect(tilesOf('burst', '516')).toEqual([]);
    });

    it('counts 覺醒 for the one who gave it', async () => {
        await mountHook();
        burstOn();
        appear('me', 8001, 100);
        appear('p1', 8001, 100);
        me(100);
        party(100, 'me', 'p1');
        cast('me', 58014);
        const now = Date.now() / 1000;
        cc('p1', 516, now + 1, now + 11);
        await tick(2000);
        expect(tilesOf('burst', '516')).toMatchObject([{ holderId: 'me', sec: '9', tone: '#5cc26a' }]);
        await tick(10_000);
        expect(tilesOf('burst', '516')).toEqual([]);
    });

    it('counts 安全屋 down in a dungeon and speaks once', async () => {
        await mountHook();
        sessionMock.inDungeon.value = true;
        const now = Math.floor(Date.now() / 1000);
        appear('boss', 7615, now);
        await tick(250);
        expect(room()).toMatchObject([{ label: '安全屋', sec: '9', state: 'warn', hl: true }]);
        await tick(3000);
        expect(speechMock.say.mock.calls.map(c => c[0])).toEqual(['安全屋 8 秒']);
        sessionMock.inDungeon.value = false;
        await tick(250);
        expect(room()).toEqual([]);
    });

    it.each([true, false])('lights 安全屋 up as it comes to a player, without the name (voice: %s)', async sayName => {
        await mountHook();
        const s = testSettings();
        s.mechanics.safeRoom = { ...s.mechanics.safeRoom, voice: false, sayName };
        fire(OV.settings, s);
        sessionMock.inDungeon.value = true;
        const At = () => Math.floor(Date.now() / 1000);
        const mark = (Id: string) => ev({ EventId: 48, At: At(), Id, Kind: 'room', Clock: 0, State: 'on', Ms: Date.now() });
        appear('me', 8001, At(), 'Me');
        me(At());
        // The same effect in another fight.
        mark('me');
        await tick(250);
        expect(speechMock.say).not.toHaveBeenCalled();
        appear('boss', 7615, At());
        await tick(6800);
        mark('me');
        await tick(250);
        expect(room()).toMatchObject([{ label: '安全屋', sec: '2', state: 'warn', hl: true, isSelf: true, tone: s.general.gone }]);
        expect(speechMock.say.mock.calls.map(c => c[0])).toEqual(sayName ? ['Me'] : []);
        await tick(1500);
        appear('room', 7622, At());
        await tick(3000);
        expect(room()).toMatchObject([{ label: '安全屋', state: 'warn', isSelf: true }]);
        ev({ EventId: 2, At: At(), Id: 'room' });
        await tick(250);
        expect(room()).toMatchObject([{ label: '安全屋', state: 'ok' }]);
    });

    it('信念 speaks before it fires, and stays away outside dungeons when told to', async () => {
        await mountHook();
        const faith = () => tilesOf('misc', '428');
        const now = Date.now() / 1000;
        appear('me', 8001, Math.floor(now), 'Me');
        me(Math.floor(now));
        cc('me', 425, now, 0);
        tuairim.value = { value: 98, max: 100, at: now };
        await tick(250);
        expect(faith()).toMatchObject([{ sec: '0:12', label: '98%', state: 'cooling' }]);
        expect(speechMock.say).not.toHaveBeenCalled();
        await tick(4000);
        expect(speechMock.say.mock.calls.map(c => c[0])).toEqual(['信念 10 秒']);
        cc('me', 428, now + 4, now + 34);
        await tick(250);
        expect(faith()).toMatchObject([{ sec: '', label: '觸發中', hl: true }]);
        const s = testSettings();
        s.mechanics.faith.outside = false;
        fire(OV.settings, s);
        await tick(250);
        expect(faith()).toEqual([]);
        sessionMock.inDungeon.value = true;
        await tick(250);
        expect(faith()).toHaveLength(1);
        sessionMock.inDungeon.value = false;
        tuairim.value = null;
    });

    it('speaks 安全屋 with its 雜項 item off', async () => {
        await mountHook();
        const s = testSettings();
        s.misc.items.find(i => i.id === 907622)!.enabled = false;
        fire(OV.settings, s);
        sessionMock.inDungeon.value = true;
        appear('boss', 7615, Math.floor(Date.now() / 1000));
        await tick(1000);
        expect(data.tiles.value.misc.has('907622')).toBe(false);
        expect(speechMock.say).toHaveBeenCalledTimes(1);
    });

    it('ends 安全屋 when the boss vanishes alive, and never picks it up again', async () => {
        await mountHook();
        sessionMock.inDungeon.value = true;
        const At = () => Math.floor(Date.now() / 1000);
        appear('boss', 7615, At());
        await tick(12_000);
        expect(room()).toMatchObject([{ sec: '60', state: 'ok', hl: false, faint: false }]);
        ev({ EventId: 2, At: At(), Id: 'boss' });
        speechMock.say.mockClear();
        await tick(130_000);
        expect(room()).toEqual([]);
        expect(speechMock.say).not.toHaveBeenCalled();
        // Left without a disappear packet, then back in.
        appear('boss2', 7615, At());
        await tick(5000);
        expect(room()).toHaveLength(1);
        sessionMock.inDungeon.value = false;
        await tick(5000);
        sessionMock.inDungeon.value = true;
        await tick(130_000);
        expect(room()).toEqual([]);
        appear('boss3', 7615, At());
        await tick(250);
        expect(room()).toMatchObject([{ label: '安全屋', sec: '9', state: 'warn', hl: true }]);
    });

    it('shows a ball beside 安全屋 until it bursts', async () => {
        await mountHook();
        sessionMock.inDungeon.value = true;
        const now = Date.now();
        const At = Math.floor(now / 1000);
        appear('boss', 7615, At);
        ev({ EventId: 49, At, Id: 'boss', EndMs: now + 20_000, Left: 6, Total: 10 });
        await tick(250);
        expect(tilesOf('misc', '952407')).toMatchObject([{ label: '6/10', sec: '20', state: 'cooling', mask: 0.4 }]);
        expect(room()).toHaveLength(1);
        ev({ EventId: 49, At, Id: 'boss', EndMs: now + 20_000, Left: 0, Total: 10, Gone: true });
        await tick(250);
        expect(tilesOf('misc', '952407')).toEqual([]);
        expect(room()).toHaveLength(1);
    });

    it('tells a ball as it comes and as its time runs out, until it bursts', async () => {
        await mountHook();
        const s = testSettings();
        const both = { ...emptyNotice(), text: true, voice: true };
        s.misc.items.find(i => i.id === BALL_ITEM)!.notices = { appear: both, warn: { ...both, voiceMessage: '剩 {次數} 下' } };
        fire(OV.settings, s);
        sessionMock.inDungeon.value = true;
        const At = Math.floor(Date.now() / 1000);
        const EndMs = Date.now() + 20_000;
        const ball = (Left: number, Gone?: boolean) => ev({ EventId: 49, At, Id: 'boss', EndMs, Left, Total: 10, Gone });
        const lit = () => tilesOf('misc', '952407').map(t => t.hl);
        const said = () => speechMock.say.mock.calls.map(c => c[0]).filter(x => !x.startsWith('安全屋'));
        appear('boss', 7615, At);
        ball(10);
        await tick(250);
        expect([said(), lit()]).toEqual([['籠罩出現 20 秒'], [true]]);
        const over = speechMock.lines.at(-1)!.over!;
        expect(over()).toBe(false);
        await tick(5000);
        ball(3);
        await tick(250);
        expect(lit()).toEqual([false]);
        await tick(10_000);
        expect([said(), lit()]).toEqual([['籠罩出現 20 秒', '剩 3 下'], [true]]);
        ball(0, true);
        await tick(250);
        expect([data.alerts.value, lit(), over()]).toEqual([[], [], true]);
    });

    it('a BOSS CC reminds in dungeons only, and no more once the boss is down', async () => {
        await mountHook();
        const s = testSettings();
        s.ccBoss.items[0].notices = { appear: { ...emptyNotice(), voice: true } };
        fire(OV.settings, s);
        const now = Date.now() / 1000;
        appear('boss', BOSS_RACE, now);
        cc('boss', 1164, now, now + 60);
        await tick(250);
        expect(speechMock.lines).toEqual([]);
        sessionMock.inDungeon.value = true;
        await tick(250);
        cc('boss', 1164, now + 1, now + 90);
        cc('boss', 1164, Date.now() / 1000, 0);
        await tick(250);
        appear('b2', BOSS_RACE, Date.now() / 1000);
        await tick(250);
        cc('b2', 1164, Date.now() / 1000, Date.now() / 1000 + 60);
        await tick(250);
        const last = speechMock.lines.at(-1)!;
        expect(last.over!()).toBe(false);
        ev({ EventId: eventIdEntityDown, At: Date.now() / 1000, Id: 'b2' });
        await tick(250);
        expect(last.over!()).toBe(true);
    });

    it('信念 is silent once the boss is down', async () => {
        await mountHook();
        const now = Math.floor(Date.now() / 1000);
        sessionMock.inDungeon.value = true;
        appear('me', 8001, now, 'Me');
        me(now);
        cc('me', 425, now, 0);
        appear('boss', BOSS_RACE, now);
        ev({ EventId: eventIdEntityDown, At: now, Id: 'boss' });
        tuairim.value = { value: 98, max: 100, at: now };
        await tick(5000);
        expect(speechMock.say).not.toHaveBeenCalled();
        tuairim.value = null;
    });

    it('a dead boss takes its marks away', async () => {
        await mountHook();
        sessionMock.inDungeon.value = true;
        const At = Math.floor(Date.now() / 1000);
        appear('boss', 7602, At);
        ev({ EventId: 48, At, Id: 'r', Kind: 'rock', Clock: 3, State: 'on' });
        await tick(250);
        expect(data.field.value.rocks).toHaveLength(1);
        ev({ EventId: eventIdEntityDown, At, Id: 'boss' });
        await tick(250);
        expect(data.field.value.rocks).toEqual([]);
    });

    it('makes sentences in the first 30 s of a room, also with its boss there', async () => {
        await mountHook();
        const s = testSettings();
        s.voice.ai.on = true;
        fire(OV.settings, s);
        sessionMock.inDungeon.value = true;
        const At = Math.floor(Date.now() / 1000);
        sessionMock.zoneAt.value = At;
        prepareMock.mockClear();
        appear('boss', 7615, At);
        await tick(10_000);
        expect(prepareMock.mock.calls.length).toBeGreaterThan(0);
        expect(prepareMock.mock.calls.every(c => c[3] === false)).toBe(true);
        // The main window may look at another target.
        ev({ EventId: 1, At: At - 100, Id: 'old', Name: 'old', RaceId: BOSS_RACE });
        ev({ EventId: eventIdEntityDown, At: At - 50, Id: 'old' });
        fire(OV.target, { targetId: 'old' });
        await tick(25_000);
        expect(prepareMock.mock.lastCall![3]).toBe(true);
    });

    it('tells the rocks of 二王 from 53% life, then counts to their landing', async () => {
        await mountHook();
        sessionMock.inDungeon.value = true;
        const At = Math.floor(Date.now() / 1000);
        const life = (Life: number) => ev({ EventId: 26, At, Id: 'boss', Life });
        appear('boss', 7602, At);
        ev({ EventId: 20, At, Id: 'boss', MaxLife: 1000 });
        life(600);
        await tick(250);
        expect(data.field.value.soon).toBeUndefined();
        life(520);
        await tick(250);
        expect(data.field.value.soon).toEqual({ sec: null });
        life(500);
        ev({ EventId: 48, At, Id: 'boss', Kind: 'rock', Clock: 0, State: 'soon', Ms: Date.now() });
        await tick(250);
        expect(data.field.value.soon).toEqual({ sec: 3 });
        ev({ EventId: 48, At, Id: 'r', Kind: 'rock', Clock: 3, State: 'on' });
        await tick(250);
        expect(data.field.value).toEqual({ rocks: [{ clock: 3, state: 'on' }], orbs: [] });
    });

    it('marks rocks and drops an orb that left view', async () => {
        await mountHook();
        sessionMock.inDungeon.value = true;
        const At = Math.floor(Date.now() / 1000);
        ev({ EventId: 48, At, Id: 'r', Kind: 'rock', Clock: 3, State: 'on' });
        appear('o', 7616, At);
        ev({ EventId: 48, At, Id: 'o', Kind: 'orb', Clock: 7, State: 'on' });
        await tick(250);
        expect(data.field.value).toEqual({ rocks: [{ clock: 3, state: 'on' }], orbs: [{ clock: 7, life: null, max: null }] });
        ev({ EventId: 2, At, Id: 'o' });
        await tick(250);
        expect(data.field.value.orbs).toEqual([]);
    });
});
