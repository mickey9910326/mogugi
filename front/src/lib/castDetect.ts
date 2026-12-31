import type { EntityCondition } from '@/eventActor';

export interface CastRecord {
    CCId: number;
    At: number;
    AttackerId: string;
}

// The game re-sends active conditions constantly and nudges the server end time
// (SBT) by under a second; only a larger move, or a DisableAt move, is a new cast.
export function isCast(
    prev: Pick<EntityCondition, 'DisableAt'> | undefined, now: Pick<EntityCondition, 'DisableAt'>, prevSbt?: string, sbt?: string,
): boolean {
    if (!prev) return true;
    const a = Number(prevSbt);
    const b = Number(sbt);
    if (prevSbt !== undefined && sbt !== undefined && Number.isFinite(a) && Number.isFinite(b)) {
        return Math.abs(a - b) >= 1000;
    }
    return Math.abs(prev.DisableAt - now.DisableAt) >= 1.0;
}
