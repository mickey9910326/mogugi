import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { CcSectionId } from '@/lib/overlaySections';
import { defaultFrameRec, frameField } from '@/lib/overlayFrames';
import { condNameMap } from '@/store';

vi.mock('../../overlay/overlayLink', async () => (await import('./testSettings')).linkMock);
vi.mock('../../overlay/useOverlayState', async () => (await import('./testSettings')).stateMock);
import { desktop, resetSettings, setLayouts, settings, use } from './testSettings';
import { useCcSettings } from './useCcSettings';

const page = (section: CcSectionId) => use(() => useCcSettings(() => section));
const ids = (s: CcSectionId) => settings.value[s].items.map(i => i.id);
const item = (s: CcSectionId, id: number) => settings.value[s].items.find(i => i.id === id)!;
const L = { enabled: true, anchor: 'tl' as const, x: 5, y: 0, width: 120, maxRows: 1 };

beforeEach(() => {
    resetSettings();
    condNameMap.value = { 1164: '減少防禦/保護 1164', 680: '戰場的序曲 680', 476: '要害貫通 476', 511: '銳利 511', 1124: '圖安之歌 1124' };
});

describe('the items of a CC page', () => {
    it('雜項 starts with the 信念 item and the mechanics', () => {
        expect(ids('misc')).toEqual([428, 907622, 952407]);
        expect(page('misc').nameOf(item('misc', 907622))).toBe('四王安全屋（安樂的碎片）');
    });

    it('every 雜項 item is a block with a look of its own', () => {
        const p = page('misc');
        expect(p.blocks.value.map(b => [b.id, b.kind, b.follow])).toEqual([
            ['misc-428', 'unit', null], ['misc-907622', 'unit', null], ['misc-952407', 'unit', null],
        ]);
        p.onLook('misc-907622', { ...p.blocks.value[1].look, size: 's' });
        const [id, lay] = desktop.setLayout.mock.calls[0];
        expect([id, JSON.parse(lay.frame).look.size]).toEqual(['misc-907622', 's']);
        expect(settings.value.misc.look.size).not.toBe('s');
    });

    it('不提醒條件 is only for music CCs', () => {
        const p = page('ccSelf');
        expect([680, 476].map(id => p.isMusic(item('ccSelf', id)))).toEqual([true, false]);
    });

    it('removing an item leaves the layouts alone unless they name it', () => {
        page('ccBoss').remove(item('ccBoss', 1164));
        expect(ids('ccBoss')).not.toContain(1164);
        expect(desktop.removeLayout).not.toHaveBeenCalled();
        expect(desktop.setLayout).not.toHaveBeenCalled();
    });

    it('removing a pulled-out item drops its layout and its order key', () => {
        setLayouts({ 'ccBoss-1164': L, ccBoss: { ...L, order: ['1165', '1164'] } });
        page('ccBoss').remove(item('ccBoss', 1164));
        expect(desktop.removeLayout).toHaveBeenCalledWith('ccBoss-1164');
        expect(desktop.setLayout).toHaveBeenCalledWith('ccBoss', { ...L, order: ['1165'] });
    });

    it('↺ restores an edited item and keeps its place', () => {
        const p = page('ccBoss');
        p.setLabel(1164, '物保');
        p.setWarnSec(1164, '12');
        expect(settings.value.ccBoss.items[0]).toMatchObject({ label: '物保', warnSec: 12 });
        p.reset(1164);
        expect(settings.value.ccBoss.items[0]).toMatchObject({ id: 1164, label: '減物保', warnSec: 30 });
        expect(desktop.setLayout).not.toHaveBeenCalled();
    });

    it('a label is cut at six characters; bad seconds are ignored, large ones capped', () => {
        const p = page('ccBoss');
        p.setLabel(1164, '一二三四五六七');
        expect(item('ccBoss', 1164).label).toBe('一二三四五六');
        for (const raw of ['', '0', 'abc']) p.setWarnSec(1164, raw);
        expect(item('ccBoss', 1164).warnSec).toBe(30);
        p.setWarnSec(1164, '9999');
        expect(item('ccBoss', 1164).warnSec).toBe(600);
    });
});

describe('the CC picker', () => {
    it('adds a CC and marks the ones already there', () => {
        condNameMap.value = { ...condNameMap.value, 999: '測試狀態 999' };
        const p = page('ccBoss');
        p.openPicker({ mode: 'add' });
        expect([1164, 999].map(p.picker.value!.markOf)).toEqual(['added', '']);
        p.onPick(999);
        expect(ids('ccBoss')).toEqual([1164, 1165, 1166, 323, 1122, 1161, 999]);
        expect(item('ccBoss', 999)).toMatchObject({ label: '測試狀態', ids: [999] });
        expect(p.picker.value).toBeNull();
        expect(p.openId.value).toBe(999);
    });

    it('picks an icon, one more watched CC and the 不提醒條件 CC of an item', () => {
        const p = page('ccSelf');
        p.openPicker({ mode: 'icon', id: 680 });
        p.iconSrc.value = 'skill';
        p.onPick(20018);
        p.openPicker({ mode: 'alt', id: 680 });
        expect(p.picker.value!.markOf(680)).toBe('added');
        p.onPick(511);
        p.openPicker({ mode: 'renew', id: 680 });
        p.onPick(1124);
        expect(item('ccSelf', 680)).toMatchObject({ icon: { kind: 'skill', id: 20018 }, renew: 1124 });
        expect(item('ccSelf', 680).ids).toEqual(expect.arrayContaining([680, 511]));
    });
});

describe('moving an item between frames', () => {
    it('往後 in the main frame writes the section order, detached keys stay put', () => {
        setLayouts({ 'ccSelf-193': L });
        page('ccSelf').move('192', { step: 1 });
        const [id, lay] = desktop.setLayout.mock.calls.at(-1)!;
        expect(id).toBe('ccSelf');
        expect(lay.order.slice(0, 4)).toEqual(['680', '193', '476', '192']);
    });

    it('往前 does nothing on the first item', () => {
        page('ccSelf').move('680', { step: -1 });
        expect(desktop.setLayout).not.toHaveBeenCalled();
    });

    it('moving a member out of a two-member group leaves a unit that carries the frame', () => {
        const frame = frameField(defaultFrameRec('ccParty', 'group', 1));
        setLayouts({ 'ccParty-g1': { ...L, order: ['476', '1225'], frame } });
        page('ccParty').move('476', { frame: 'ccParty' });
        expect(desktop.setLayout).toHaveBeenCalledWith('ccParty-1225', expect.objectContaining({ frame }));
        expect(desktop.removeLayout).toHaveBeenCalledWith('ccParty-g1');
        expect(desktop.setLayout.mock.calls.some(c => c[0] === 'ccParty')).toBe(true);
    });

    it('新的框 saves a unit at the centre, and does nothing for a unit', () => {
        page('ccSelf').move('193', 'new');
        expect(desktop.setLayout).toHaveBeenCalledWith('ccSelf-193', expect.objectContaining({ anchor: 'center', x: 0, y: 0, dock: '' }));
        desktop.setLayout.mockClear();
        setLayouts({ 'ccSelf-193': { ...L, frame: frameField(defaultFrameRec('ccSelf', 'unit', 1)) } });
        page('ccSelf').move('193', 'new');
        expect(desktop.setLayout).not.toHaveBeenCalled();
        expect(desktop.removeLayout).not.toHaveBeenCalled();
    });

    it('moving the last member of a unit back removes its layout', () => {
        setLayouts({ 'ccSelf-193': L });
        page('ccSelf').move('193', { frame: 'ccSelf' });
        expect(desktop.removeLayout).toHaveBeenCalledWith('ccSelf-193');
    });
});

describe('frame blocks', () => {
    const rec1 = defaultFrameRec('ccParty', 'group', 1);
    const withGroup = (rec: object = rec1) => {
        setLayouts({ 'ccParty-g1': { ...L, order: ['476', '1225'], frame: JSON.stringify(rec) } });
        return page('ccParty');
    };
    const lastFrame = () => JSON.parse(desktop.setLayout.mock.calls.at(-1)![1].frame);

    it('one block per frame, items split between them', () => {
        const [main, group] = withGroup().blocks.value;
        expect(group).toMatchObject({ title: '隊伍 CC 1', keys: ['476', '1225'], follow: true, open: false });
        expect(main.keys).toContain('680');
        expect(main.keys).not.toContain('476');
        expect(main.follow).toBeNull();
    });

    it('自訂 copies the section look, back to follow clears it', () => {
        withGroup().onFollow('ccParty-g1', false);
        expect(desktop.setLayout.mock.calls.at(-1)![0]).toBe('ccParty-g1');
        expect(lastFrame()).toMatchObject({ n: 1, look: settings.value.ccParty.look });
        withGroup({ ...rec1, look: settings.value.ccParty.look }).onFollow('ccParty-g1', true);
        expect(lastFrame().look).toBeNull();
    });

    it('↺ on a pulled frame restores its default record; main ↺ clears the title text', () => {
        const p = withGroup({ ...rec1, name: '我的', titleOn: true });
        p.onReset('ccParty-g1');
        expect(lastFrame()).toEqual({ n: 1, name: '隊伍 CC 1', titleOn: null, look: null });
        settings.value.ccParty.look.titleText = '隊伍';
        expect(p.blocks.value[0].title).toBe('隊伍');
        p.onReset('ccParty');
        expect(settings.value.ccParty.look.titleText).toBe('');
    });

    it('editing the title text renames the frame; on the main frame the look is saved', () => {
        const p = withGroup();
        const [main, group] = p.blocks.value;
        p.onLook('ccParty-g1', { ...group.look, titleText: '輔助' });
        expect(lastFrame()).toMatchObject({ n: 1, name: '輔助', look: null });
        expect(settings.value.ccParty.look.title).toBe(true);
        p.onLook('ccParty', { ...main.look, title: false });
        expect(settings.value.ccParty.look.title).toBe(false);
    });

    it('burst shows its pulled frames too', () => {
        setLayouts({ 'burst-900206': { ...L, frame: frameField(defaultFrameRec('burst', 'unit', 1)) } });
        expect(page('burst').blocks.value).toHaveLength(2);
    });

    it('unrecorded frames are numbered like the desktop does: groups first, then units', () => {
        setLayouts({ 'ccParty-680': L, 'ccParty-g1': { ...L, order: ['476', '1225'] } });
        expect(page('ccParty').blocks.value.slice(1).map(b => [b.title, b.keys]))
            .toEqual([['隊伍 CC 1', ['476', '1225']], ['隊伍 CC 2', ['680']]]);
    });
});
