import { describe, expect, it } from 'vitest';
import * as p from '@/protocols';
import { buildGear } from './gearCode';
import { recordGearInput } from './recordGear';

const ev = (EventId: number, rest: object) => ({ EventId, At: 100, Id: '1', ...rest }) as p.eventBase;

describe('recordGearInput', () => {
    it('makes the gear of the moment out of the events of the line', () => {
        const profile = { titles: { titleId: 7, optionTitleId: 0 }, talent: null, multiClass: null, ogham: null, skillRanks: { 59120: 18 }, egoWeapons: null };
        const input = recordGearInput({ At: 1_800_000_000, Name: '測試角色', Events: [
            ev(p.eventIdOwnerEquipment, { Items: [{ pocket: 10, eid: '9', item: { id: 40010 } }], Totems: [], ComboCard: [{ skill: 22011, bonus: 0 }] }),
            ev(p.eventIdOwnerExtraSets, { Active: 1, Sets: [{ index: 1, items: [] }] }),
            ev(p.eventIdOwnerStats, { Panel: { level: 200, weaponSet: 1 } }),
            ev(p.eventIdOwnerProfile, { Profile: profile }),
            ev(p.eventIdOwnerFarm, { Recorded: true, Count: 1, RecordedAt: 5, Items: [{ facilityId: 57, metadata: 'EST:1:5;' }] }),
            ev(p.eventIdOwnerAstrology, { Charts: null, Active: 0, Deck: [1, 2, 3, 4, 5], CardLevels: null }),
            ev(p.eventIdOwnerPets, { Pets: [{ race: 3, level: 9 }] }),
            ev(p.eventIdOwnerDolls, { Dolls: { owned: [1], active: [1] } }),
            ev(p.eventIdOwnerConditions, { conditions: [{ id: 680, params: '' }] }),
        ] }, 'v1');
        const gear = buildGear(input);
        expect(gear).toMatchObject({
            name: '測試角色', source: { version: 'v1' }, panel: { weaponSet: 1 }, profile: { titles: { titleId: 7 } },
            items: [{ pocket: 10, item: { id: 40010 } }], totems: [], comboCard: [{ skill: 22011, bonus: 0 }],
            extraSets: { active: 1 }, farm: [{ facility: 57 }], astrology: { active: 0 }, pets: [{ race: 3 }],
            dolls: { owned: [1] }, conditions: [{ id: 680 }],
        });
        expect(new Date(gear.capturedAt as string).getTime()).toBe(1_800_000_000_000);
    });

    it('leaves out what was not read', () => {
        const gear = buildGear(recordGearInput({ At: 1, Name: '', Events: [] }, 'v1'));
        for (const key of ['name', 'totems', 'farm', 'extraSets', 'astrology', 'pets', 'dolls', 'comboCard', 'conditions']) {
            expect(gear).not.toHaveProperty(key);
        }
    });
});
