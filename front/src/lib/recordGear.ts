// recordGear.ts — the gear code of a recorded run, from the gear line of its file.
import type { eventBase } from '@/protocols';
import { dispatchEvents, type EventSink } from './eventDispatch';
import { encodeGear, type GearInput } from './gearCode';

/** A line of a run file: the character as it was on entering the dungeon. */
export interface RecordGear {
    At: number;
    Name: string;
    Events: eventBase[];
}

export function recordGearInput({ At, Name, Events }: RecordGear, version: string): GearInput {
    const input: GearInput = {
        name: Name, panel: null, profile: null, equipment: [], totems: null, magicCircles: null, farm: null,
        conditions: null, version, now: new Date(At * 1000),
    };
    const sink: Partial<EventSink> = {
        ownerEquipment: (equipment, totems, magicCircles, comboCard) => Object.assign(input, { equipment, totems, magicCircles, comboCard }),
        ownerExtraSets: extraSets => { input.extraSets = extraSets; },
        ownerAstrology: astrology => { input.astrology = astrology; },
        ownerPets: pets => { input.pets = pets; },
        ownerDolls: dolls => { input.dolls = dolls; },
        ownerStats: panel => { input.panel = panel; },
        ownerProfile: profile => { input.profile = profile; },
        ownerConditions: conditions => { input.conditions = conditions; },
        ownerFarm: farm => { input.farm = farm; },
    };
    // The line holds no other events.
    dispatchEvents(Events, sink as EventSink);
    return input;
}

export const recordGearCode = (gear: RecordGear) => encodeGear(recordGearInput(gear, __APP_VERSION__));
