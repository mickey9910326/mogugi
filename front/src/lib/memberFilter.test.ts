import { describe, expect, it } from 'vitest';
import { isSetMember, isShown, memberCellDisabled, memberRows, moveMember, normalizeMembers, removeMember, setMember, type MemberFilter } from './memberFilter';

const mk = (name: string): MemberFilter => ({ name, all: true, ccParty: true, cooldown: true, playing: true });

describe('memberFilter', () => {
    it('setMember appends, updates and never removes', () => {
        const l = setMember([], 'A', 'ccParty', false);
        expect(l).toEqual([{ name: 'A', all: true, ccParty: false, cooldown: true, playing: true }]);
        const back = setMember(l, 'A', 'ccParty', true);
        expect(back).toEqual([mk('A')]);
        expect(l[0].ccParty).toBe(false);
    });

    it('isShown follows the flags', () => {
        const l = setMember([], 'A', 'ccParty', false);
        expect(isShown(l, 'A', 'ccParty')).toBe(false);
        expect(isShown(l, 'A', 'cooldown')).toBe(true);
        const off = setMember([], 'A', 'all', false);
        for (const k of ['all', 'ccParty', 'cooldown'] as const) expect(isShown(off, 'A', k)).toBe(false);
        expect(isShown(off, 'A', 'playing')).toBe(true);
        const quiet = setMember([], 'A', 'playing', false);
        expect([isShown(quiet, 'A', 'playing'), isShown(quiet, 'A', 'all')]).toEqual([false, true]);
        expect(isShown(l, 'B', 'all')).toBe(true);
        expect(isShown(l, undefined, 'all')).toBe(true);
    });

    it('normalizeMembers cleans input', () => {
        expect(normalizeMembers([{ name: 'A' }, { name: 'A', all: false }, { name: '' }, 3])).toEqual([mk('A')]);
        expect(normalizeMembers(null)).toEqual([]);
        expect(normalizeMembers([{ name: 'A', all: 'no' }])).toEqual([mk('A')]);
    });

    it('moveMember and removeMember', () => {
        const [a, b, c] = ['a', 'b', 'c'].map(mk);
        expect(moveMember([a, b, c], 0, 2)).toEqual([b, c, a]);
        expect(removeMember([a, b], 'a')).toEqual([b]);
    });

    it('isSetMember accepts only a name, a known key and a boolean', () => {
        expect(isSetMember({ name: 'A', key: 'all', value: false })).toBe(true);
        expect(isSetMember({ name: 'A', key: 'x', value: false })).toBe(false);
        expect(isSetMember({ name: '', key: 'all', value: true })).toBe(false);
        expect(isSetMember({ name: 'A', key: 'all', value: 'no' })).toBe(false);
        expect(isSetMember(null)).toBe(false);
    });

    it('memberRows puts self first, in the roster or not, and keeps the roster order', () => {
        const [me, b] = [{ Id: '1', Name: 'Me' }, { Id: '2', Name: 'B' }];
        const both = [{ name: 'Me', isSelf: true }, { name: 'B', isSelf: false }];
        expect([[me, b], [b, me], [b]].map(r => memberRows(r, 'Me'))).toEqual([both, both, both]);
        expect(memberRows([], '')).toEqual([]);
    });
    it('the own 隊伍CC cell is locked unless 自身 CC is merged into it', () => {
        const cell = (withSelf: boolean, all = true) => memberCellDisabled([{ ...mk('A'), all }], 'A', 'ccParty', true, withSelf);
        expect([cell(false), cell(true), cell(true, false)]).toEqual([true, false, true]);
    });
    it('memberRows skips unnamed roster entries', () => {
        expect(memberRows([{ Id: '1', Name: '' }, { Id: '2', Name: 'B' }], 'Me'))
            .toEqual([{ name: 'Me', isSelf: true }, { name: 'B', isSelf: false }]);
    });
});
