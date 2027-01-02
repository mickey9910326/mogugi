import { describe, expect, it } from 'vitest';
import { patchReminder, reminderRows, ROOM_NAME, type ReminderNames } from './reminders';
import { defaultOverlaySettings, normalizeOverlaySettings, type AlertRule } from '@/lib/overlaySettings';
import { BALL_ITEM, defaultCcItem, emptyNotice, SAFE_ROOM_ITEM } from '@/lib/overlaySections';

const names: ReminderNames = { ccNameOf: id => `狀態${id}`, itemNameOf: (_s, it) => `項目${it.id}`, skillNameOf: id => `技能${id}`, player: '甲', bossName: '王' };
const rule = (o: Partial<AlertRule> = {}): AlertRule => ({
    id: 'r', enabled: true, kind: 'countdown', target: 'boss', ccId: 9, times: [30], every: 1, conds: [], join: 'and', text: true, textMessage: '',
    voice: true, voiceMessage: '', textKeep: 5, loud: false, dismiss: { condFails: false, ccEnds: false, replaced: false }, dungeonOnly: true, sound: '', ...o,
});
function quiet() {
    const s = defaultOverlaySettings();
    for (const sec of ['ccBoss', 'ccSelf', 'ccParty'] as const) for (const it of s[sec].items) delete it.notices;
    s.misc.items = s.misc.items.filter(i => i.id === SAFE_ROOM_ITEM);
    s.mechanics.safeRoom = { voice: false, lead: 10, sound: '', sayName: false };
    return s;
}

describe('reminderRows', () => {
    it('lists the reminders of each way with where they are set up', () => {
        const s = quiet();
        const it0 = s.ccSelf.items[0];
        it0.notices = { warn: { ...emptyNotice(), voice: true, voiceMessage: '快 {秒}' }, gone: { ...emptyNotice(), text: true } };
        it0.warnAt = [30, 10];
        s.mechanics.safeRoom.voice = true;
        s.rules = [rule()];
        const key = `cc/ccSelf/${it0.id}`;
        expect(reminderRows(s, 'text', names).map(r => [r.key, r.page, r.sample])).toEqual([
            [`${key}/gone`, 'ccSelf', `項目${it0.id} 消失了`], ['r', 'rules', '王 狀態9 剩 30 秒'],
        ]);
        const voice = reminderRows(s, 'voice', names);
        expect(voice.map(r => [r.key, r.sample])).toEqual([[`${key}/warn`, '快 30'], ['safeRoom', '安全屋 10 秒'], ['r', '目標 狀態9 剩 30 秒']]);
        expect(voice[0].when).toBe('自身 CC・剩 30、10 秒');
    });

    it('lists 籠罩之神的奇蹟 as it comes and near its end, never as gone', () => {
        const s = quiet();
        const on = { ...emptyNotice(), voice: true };
        s.misc.items.push({ ...defaultCcItem('misc', BALL_ITEM, ''), notices: { appear: on, warn: on, gone: on } });
        expect(reminderRows(s, 'voice', names).map(r => [r.key, r.when, r.sample, r.tokens])).toEqual([
            ['cc/misc/952407/appear', '雜項・出現', '籠罩出現 20 秒', ['秒', '次數']],
            ['cc/misc/952407/warn', '雜項・剩 5 秒', '籠罩剩 5 秒', ['秒', '次數']],
        ]);
    });

    it('shows a countdown down to its last number', () => {
        const s = quiet();
        s.misc.items.push({ ...defaultCcItem('misc', BALL_ITEM, ''), count: true, notices: { warn: { ...emptyNotice(), voice: true, text: true } } });
        expect(reminderRows(s, 'voice', names).map(r => [r.when, r.sample])).toEqual([['雜項・剩 5 秒起倒數', '籠罩 五，四，三，二，一']]);
        expect(reminderRows(s, 'text', names).map(r => r.sample)).toEqual(['籠罩剩 5 秒']);
        expect(normalizeOverlaySettings(JSON.parse(JSON.stringify(s))).misc.items.find(i => i.id === BALL_ITEM)!.count).toBe(true);
    });

    it('keeps a row that was just turned off', () => {
        const s = quiet();
        s.mechanics.safeRoom.sayName = true;
        expect(reminderRows(s, 'voice', names).map(r => r.key)).toEqual([ROOM_NAME]);
        patchReminder(s, ROOM_NAME, 'voice', { on: false });
        expect(reminderRows(s, 'voice', names)).toEqual([]);
        expect(reminderRows(s, 'voice', names, new Set([ROOM_NAME])).map(r => r.on)).toEqual([false]);
    });
});

describe('patchReminder', () => {
    it('turns the end of a cooldown on and off', () => {
        const s = quiet();
        const { skillId } = s.cooldown.items[0];
        const key = `cd/${skillId}`;
        patchReminder(s, key, 'voice', { on: true });
        const saved = normalizeOverlaySettings(JSON.parse(JSON.stringify(s)));
        expect(reminderRows(saved, 'voice', names).filter(r => r.key === key)).toMatchObject([{ key, page: 'cooldown', sample: `甲 技能${skillId} 好了` }]);
        patchReminder(s, key, 'voice', { on: false });
        expect(normalizeOverlaySettings(s).cooldown.items[0].ready).toBeUndefined();
    });

    it('writes words and looks where the reminder lives, and lets a look follow the panel again', () => {
        const s = quiet();
        const id = s.ccSelf.items[0].id;
        const key = `cc/ccSelf/${id}/gone`;
        patchReminder(s, key, 'text', { on: true });
        patchReminder(s, key, 'text', { message: '沒了' });
        patchReminder(s, key, 'text', { look: { px: 20, color: '#ff0000' } });
        patchReminder(s, key, 'text', { look: { keep: 8, color: undefined } });
        const saved = normalizeOverlaySettings(JSON.parse(JSON.stringify(s)));
        expect(saved.ccSelf.items[0].notices?.gone).toEqual({ ...emptyNotice(), text: true, textMessage: '沒了', textLook: { px: 20, keep: 8 } });
    });

    it('keeps the time and the emphasis of a rule in its own fields', () => {
        const s = quiet();
        s.rules = [rule()];
        patchReminder(s, 'r', 'text', { look: { loud: true } });
        patchReminder(s, 'r', 'text', { look: { keep: 12 } });
        patchReminder(s, 'r', 'text', { look: { px: 30 } });
        patchReminder(s, 'r', 'text', { look: { keep: undefined } });
        expect(normalizeOverlaySettings(JSON.parse(JSON.stringify(s))).rules[0]).toMatchObject({ loud: true, textKeep: 12, textLook: { px: 30 } });
    });
});
