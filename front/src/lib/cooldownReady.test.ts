import { describe, expect, it } from 'vitest';
import { createCooldownReady } from './cooldownReady';
import { defaultCooldownItem, defaultCooldownSection, emptyNotice, type CooldownItem } from './overlaySections';
import type { CooldownRowVM } from './skillCooldown';

const row = (id: string, remaining: number): CooldownRowVM => ({ id, name: `名${id}`, isSelf: id === 'me', skills: [{ skillId: 5, remaining, total: 60 }] });
const setup = (o: Partial<CooldownItem> = {}) => {
    const sec = { ...defaultCooldownSection(), items: [{ ...defaultCooldownItem(5), ready: { ...emptyNotice(), voice: true }, ...o }] };
    const c = createCooldownReady();
    return (rows: CooldownRowVM[]) => c.step({ sec, rows, ownerId: 'me', partyIds: ['me', 'a'], ownArcana: null, nameOf: () => '技' });
};

describe('cooldown ready', () => {
    it('tells once as the cooldown ends, and again after the next use', () => {
        const step = setup();
        const said = [0, 3, 0, 0, 60, 0].map(left => step([row('me', left), row('a', left)]).fires.map(f => f.voiceText));
        expect(said).toEqual([[], [], ['技 好了', '名a 技 好了'], [], [], ['技 好了', '名a 技 好了']]);
    });
    it('keeps its text until the skill is used again', () => {
        const step = setup();
        expect([...step([row('me', 0)]).ccLive]).toEqual(['cd/5:me']);
        expect(step([row('me', 60)]).ccLive.size).toBe(0);
    });
    it.each([
        ['only the own one', { who: 'self' as const }, ['me']],
        ['nobody outside the party', {}, ['me', 'a']],
        ['anyone', { who: 'all' as const }, ['me', 'a', 'b']],
        ['none while off', { enabled: false }, []],
        ['none of another arcana', { arcana: [3] }, []],
    ])('follows who is shown: %s', (_n, o, ids) => {
        const step = setup(o);
        step(['me', 'a', 'b'].map(x => row(x, 1)));
        expect(step(['me', 'a', 'b'].map(x => row(x, 0))).fires.map(f => f.actorId)).toEqual(ids);
    });
});
