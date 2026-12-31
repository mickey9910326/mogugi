import { describe, it, expect } from 'vitest';
import type { eventGameMessage } from '@/protocols';
import { buildRows } from '@/lib/chatDisplay';
import { localDate, mergeDay } from '@/lib/chatStore';
import { dayMerger, rowBuilder } from './liveList';

const START = new Date(2026, 0, 2, 12).getTime();
const DAY = localDate(START / 1000);
const ev = (i: number, ms: number, opcode: string, type: string, msg: string) => ({
    EventId: 45, At: Math.floor(ms / 1000), AtMs: ms, Id: `id${i}`, Opcode: opcode, Type: type,
    From: '', SenderKind: 'server', Message: msg,
}) as unknown as eventGameMessage;

/** Announcement pairs and plain lines at uneven gaps, some arriving late or twice. */
function stream(): eventGameMessage[] {
    const out: eventGameMessage[] = [];
    let ms = START;
    for (let i = 0; i < 60; i++) {
        ms += [100, 400, 900, 2500][i % 4];
        const msg = `m${Math.floor(i / 3)}`;
        out.push(ev(i, ms, ...([['526C', '<ALL_CHANNELS>/8'], ['526D', '2'], ['526C', '*/-']][i % 3] as [string, string]), msg));
        if (i % 17 === 5) out.push(ev(i + 100, ms - 3000, '526C', '*/-', 'late'));
        if (i % 13 === 4) out.push(out[out.length - 1]);
    }
    return out;
}

describe('live list', () => {
    it('gives what merging and building from scratch gives, step by step', () => {
        const all = stream();
        const file = all.slice(0, 7);
        const merge = dayMerger(), build = rowBuilder();
        for (let n = 3; n <= all.length; n += 1 + (n % 3)) {
            const live = all.slice(3, n);
            const events = merge(file, live, DAY);
            expect(events).toEqual(mergeDay(file, live, DAY));
            expect(build(events)).toEqual(buildRows(events));
        }
    });
});
