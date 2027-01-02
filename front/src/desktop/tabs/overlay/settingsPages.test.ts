// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { defineComponent } from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defaultFrameRec, frameField } from '@/lib/overlayFrames';
import { defaultRules } from '@/lib/overlaySettings';
import { liveParty, condNameMap, ownerCharacterName, playerSkillIds, skillNameMap } from '@/store';

vi.mock('../../overlay/overlayLink', async () => (await import('./testSettings')).linkMock);
vi.mock('../../overlay/useOverlayState', async () => (await import('./testSettings')).stateMock);
import { desktop, resetSettings, setLayouts, settings, use } from './testSettings';
import { setVoice, useAlertsSettings } from './useAlertsSettings';
import { useCooldownSettings } from './useCooldownSettings';
import { useDpsSettings } from './useDpsSettings';
import { resetBg, resetColors, set, setScale, setTenths } from './useGeneralSettings';
import { noticeKey } from '@/lib/ccNotices';
import { SAFE_ROOM, setLead, setSound, soundName, useFrameSwitch } from './useMechanicsSettings';
import { useMemberFilter } from './useMemberFilter';
import { ruleSummary } from './ruleSummary';

beforeEach(resetSettings);

describe('通用', () => {
    it('stores the scale', () => {
        setScale(120);
        expect(settings.value.scale).toBe(120);
    });

    it('倒數小數 off leaves no trace in the settings', () => {
        setTenths(true);
        expect(settings.value.general.tenths).toBe(true);
        setTenths(false);
        expect(settings.value.general).not.toHaveProperty('tenths');
    });

    it('the colours and the panel are restored separately', () => {
        set(g => { g.warn = '#112233'; g.bg = { color: '#445566', alpha: 60 }; });
        resetColors();
        expect(settings.value.general).toMatchObject({ warn: '#e8a33d', gone: '#e5534b', ok: '#5cc26a', bg: { color: '#445566', alpha: 60 } });
        resetBg();
        expect(settings.value.general.bg).toEqual({ color: '#0e1013', alpha: 0 });
    });
});

describe('簡易戰鬥資訊', () => {
    const DPS = { enabled: false, anchor: 'tr' as const, x: -24, y: 24, width: 260, maxRows: 8 };

    it('↺ restores the font and the panel, not the columns', () => {
        const p = use(useDpsSettings);
        p.setFont({ size: 'c', px: 17 });
        p.set(d => { d.bg = { color: '#112233', alpha: 70 }; d.columns.total = true; });
        expect(settings.value.dpsLook).toMatchObject({ font: 'c', fpx: 17 });
        p.resetLook();
        expect(settings.value.dpsLook.bg).toEqual({ color: '#0e1013', alpha: 25 });
        expect(settings.value.dpsLook.font).not.toBe('c');
        expect(settings.value.dpsLook.columns.total).toBe(true);
    });

    it('the row stepper writes maxRows of the dps layout, within 1-20', () => {
        setLayouts({ dps: DPS });
        const p = use(useDpsSettings);
        p.stepRows(1);
        expect(desktop.setLayout).toHaveBeenLastCalledWith('dps', { ...DPS, maxRows: 9 });
        desktop.setLayout.mockClear();
        setLayouts({ dps: { ...DPS, maxRows: 20 } });
        p.stepRows(1);
        setLayouts({ dps: { ...DPS, maxRows: 1 } });
        p.stepRows(-1);
        expect(desktop.setLayout).not.toHaveBeenCalled();
    });
});

describe('技能冷卻', () => {
    beforeEach(() => {
        skillNameMap.value = { 20018: '憤怒衝擊', 59005: '崩壞的波動', 59143: '召喚噩夢', 59123: '死亡準星', 50001: '怪物技能' };
        playerSkillIds.value = new Set([20018, 59005, 59143, 59123]);
    });

    it('the picker lists player skills only; 秘法技能 keeps the 59000–59199 block', () => {
        const p = use(useCooldownSettings);
        p.openPicker();
        expect(p.skills.value.map(s => s.id)).toEqual([20018, 59005, 59123, 59143]);
        p.filter.value = 'arcana';
        expect(p.skills.value.map(s => s.id)).toEqual([59005, 59123, 59143]);
        expect(p.skills.value[0].sub).toBe('聖詠者');
    });

    it('lists every skill when player skills could not be loaded (old db)', () => {
        playerSkillIds.value = new Set();
        expect(use(useCooldownSettings).skills.value.map(s => s.id)).toEqual([20018, 50001, 59005, 59123, 59143]);
    });

    it('adds a picked skill and opens it', () => {
        const p = use(useCooldownSettings);
        p.openPicker();
        p.onPick(20018);
        expect(settings.value.cooldown.items.map(i => i.skillId)).toEqual([59005, 59143, 59123, 59163, 20018]);
        expect([p.picking.value, p.openId.value, p.markOf(20018)]).toEqual([false, 20018, 'added']);
    });

    it('a cooldown keeps one decimal, and ↺ restores the preset of a default skill', () => {
        const p = use(useCooldownSettings);
        p.setSecs(59005, '2.56');
        expect(settings.value.cooldown.items[0].cooldownSec).toBe(2.6);
        p.setSecs(59005, '0');
        expect(settings.value.cooldown.items[0].cooldownSec).toBe(2.6);
        p.reset(59005);
        expect(settings.value.cooldown.items[0]).toEqual({ skillId: 59005, cooldownSec: 180, ccId: 803, enabled: true, who: 'party', arcana: [] });
    });

    it('a pulled skill is its own block', () => {
        setLayouts({ 'cooldown-59143': {
            enabled: true, anchor: 'tl', x: 0, y: 0, width: 120, maxRows: 1, frame: frameField(defaultFrameRec('cooldown', 'unit', 1)),
        } });
        const [main, unit] = use(useCooldownSettings).blocks.value;
        expect(unit).toMatchObject({ title: '技能冷卻 1', keys: ['59143'] });
        expect(main.keys).not.toContain('59143');
    });
});

describe('隊友', () => {
    beforeEach(() => {
        liveParty.value = [{ Id: '1', Name: 'Me' }, { Id: '2', Name: 'B' }];
        ownerCharacterName.value = 'Me';
    });
    const flags = (...names: string[]) => names.map(name => ({ name, all: true, ccParty: true, cooldown: true, playing: true }));

    it('an edited member is remembered until it is removed', () => {
        const p = use(useMemberFilter);
        p.set('B', 'ccParty', false);
        expect(settings.value.members).toEqual([{ name: 'B', all: true, ccParty: false, cooldown: true, playing: true }]);
        p.set('B', 'ccParty', true);
        expect(settings.value.members).toEqual(flags('B'));
        p.remove('B');
        expect(settings.value.members).toEqual([]);
    });

    it('自身 has no 隊伍CC; 整體 off disables the rest but keeps their value', () => {
        const p = use(useMemberFilter);
        expect(p.rows.value.map(r => p.disabled(r.name, 'ccParty', r.isSelf))).toEqual([true, false]);
        p.set('B', 'ccParty', false);
        p.set('B', 'all', false);
        expect(p.disabled('B', 'cooldown', false)).toBe(true);
        expect(p.disabled('B', 'playing', false)).toBe(false);
        expect(p.stored('B')).toMatchObject({ ccParty: false, cooldown: true, playing: true });
    });

    it('forgets all at once', () => {
        settings.value.members = flags('a', 'b');
        use(useMemberFilter).clear();
        expect(settings.value.members).toEqual([]);
    });

    it('moves a member in the list', () => {
        settings.value.members = flags('a', 'b', 'c');
        use(useMemberFilter).move(0, 2);
        expect(settings.value.members.map(m => m.name)).toEqual(['b', 'c', 'a']);
    });
});

describe('機制與外框', () => {
    it('a frame switch keeps the rest of the layout', () => {
        const at = { enabled: false, anchor: 'tl' as const, x: 1, y: 2, width: 3, maxRows: 4 };
        setLayouts({ alerts: at });
        const f = use(useFrameSwitch);
        expect(f.frameOn('alerts')).toBe(false);
        f.setFrame('alerts', true);
        expect(desktop.setLayout).toHaveBeenLastCalledWith('alerts', { ...at, enabled: true });
    });

    it('the safe room seconds are whole and limited; an empty field changes nothing', () => {
        setLead('safeRoom', '99');
        expect(settings.value.mechanics.safeRoom.lead).toBe(60);
        setLead('safeRoom', '7.4');
        setLead('safeRoom', '');
        setLead('faith', '20');
        expect(settings.value.mechanics.safeRoom.lead).toBe(7);
        expect(settings.value.mechanics.faith.lead).toBe(20);
    });

    it('a sound belongs to a rule or to the safe room', () => {
        settings.value.rules = defaultRules();
        setSound('d-def', 'C:\\a\\b.wav');
        setSound(SAFE_ROOM, 'D:/c.wav');
        expect(settings.value.rules.find(r => r.id === 'd-def')!.sound).toBe('C:\\a\\b.wav');
        expect(soundName(settings.value.mechanics.safeRoom.sound)).toBe('c.wav');
        setSound('faith', 'D:/f.wav');
        expect(settings.value.mechanics.faith.sound).toBe('D:/f.wav');
        setSound(noticeKey('ccBoss', 1164, 'gone'), 'D:/d.wav');
        expect(settings.value.ccBoss.items[0].notices!.gone).toMatchObject({ voice: false, sound: 'D:/d.wav' });
        setSound('d-def', '');
        expect(settings.value.rules.find(r => r.id === 'd-def')!.sound).toBe('');
    });

    it('the summary says when a rule also alerts outside dungeons', () => {
        settings.value.rules = defaultRules().map(r => ({ ...r, enabled: true }));
        const [first] = settings.value.rules;
        expect(ruleSummary(first, String)).not.toContain('副本外');
        expect(ruleSummary({ ...first, dungeonOnly: false }, String)).toMatch(/（副本外也提醒）$/);
    });
});

describe('提醒', () => {
    let w: VueWrapper | null = null;
    let spoken: string[] = [];
    // Mounted, for the hooks that read the voices.
    const page = () => {
        let p!: ReturnType<typeof useAlertsSettings>;
        w = mount(defineComponent(() => { p = useAlertsSettings(); return () => null; }));
        return p;
    };
    beforeEach(() => {
        condNameMap.value = { 680: '戰場的序曲' };
        spoken = [];
        vi.stubGlobal('speechSynthesis', {
            getVoices: () => [{ name: 'Alpha', lang: 'en-US' }, { name: 'Mei', lang: 'zh-TW' }],
            speak: (u: SpeechSynthesisUtterance) => { spoken.push(u.text); },
            cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {},
        });
    });
    afterEach(() => { w?.unmount(); w = null; vi.unstubAllGlobals(); });

    it('adds countdown rules with unique ids and opens the last one', () => {
        const p = page();
        p.addRule();
        p.addRule();
        const added = settings.value.rules.slice(-2);
        expect(new Set(added.map(r => r.id)).size).toBe(2);
        expect(p.editing.value).toBe(added[1].id);
        expect(added[1]).toMatchObject({ kind: 'countdown', ccId: 680, times: [10], conds: [], textKeep: 5, loud: false, every: 30 });
    });

    it('patches and removes a rule', () => {
        const p = page();
        settings.value.rules = defaultRules().map(r => ({ ...r, enabled: true }));
        const [first] = settings.value.rules;
        p.editing.value = first.id;
        p.patchRule({ ...first, enabled: false });
        expect(settings.value.rules[0].enabled).toBe(false);
        p.removeRule(first.id);
        expect(settings.value.rules.map(r => r.id)).not.toContain(first.id);
        expect(p.editing.value).toBeNull();
    });

    it('lists the Chinese voices only', () => {
        setVoice(v => { v.muted = true; });
        expect(settings.value.voice.muted).toBe(true);
        expect(page().voiceItems.value.map(v => v.value)).toEqual(['', 'Mei']);
    });

    it('試聽 fills the sentence with test values, or the default one', () => {
        const p = page();
        p.preview('文{秒}', 680);
        p.preview('', 680);
        expect(spoken).toEqual(['文15', '測試 戰場的序曲 剩 15 秒']);
    });

    it('試聽 of the voice says what was typed, or the hint', () => {
        const p = page();
        p.tryVoice('  我自己的字 ');
        p.tryVoice(' ');
        p.tryVoice('長'.repeat(300));
        expect(spoken).toEqual(['我自己的字', p.tryHint.value, '長'.repeat(100)]);
    });

    it('試聽 of the spare voice never waits for the AI', () => {
        const p = page();
        setVoice(v => { v.ai.on = true; });
        p.tryVoice('備用', true);
        expect([spoken, p.making.value]).toEqual([['備用'], false]);
    });

    it('試聽 plays the sound of a rule', () => {
        const sounds: unknown[] = [];
        vi.stubGlobal('speechSynthesis', {
            getVoices: () => [], speak: (u: { sound?: string }) => { sounds.push(u.sound); },
            cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {},
        });
        page().preview('', 680, 'countdown', 'C:/a.wav');
        expect(sounds).toEqual(['C:/a.wav']);
    });
});
