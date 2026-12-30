// Types of the vendored buffs.js.
import type { Gear } from './normalize.js';
import type { SourceTable, Stats } from './total.js';

/** on: names with numbers. gaps: the unknown attack without them; null when the gear lacks a number of one. */
export interface Buffs {
    on: string[];
    gaps: Record<'attackMin' | 'attackMax', number | null> | null;
}

/** Null when no buff on the attack is on. */
export function withoutBuffs(gear: Gear, table: Pick<SourceTable, 'totals' | 'unclassified'>, dolls?: Stats): Buffs | null;
