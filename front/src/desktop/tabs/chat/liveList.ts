// mergeDay and buildRows that only work on what arrived since the last call:
// the native UI's interpreter needs over a second to redo a busy day.
import type { eventGameMessage } from '@/protocols';
import { buildRows, type ChatRow } from '@/lib/chatDisplay';
import { localDate, mergeDay } from '@/lib/chatStore';

const keyOf = (e: eventGameMessage) => `${e.AtMs}|${e.Id}|${e.Message}`;
/** buildRows never folds two events further apart than this. */
const PAIR_MS = 1000;

export function dayMerger() {
    let last: {
        file: eventGameMessage[]; date: string; seenLive: number; tail?: eventGameMessage;
        out: eventGameMessage[]; keys?: Set<string>;
    } | null = null;

    function append(live: eventGameMessage[]): boolean {
        const s = last!;
        if (live.length < s.seenLive || live[s.seenLive - 1] !== s.tail) return false;
        const added: eventGameMessage[] = [];
        let end = s.out[s.out.length - 1]?.AtMs ?? 0;
        for (let i = s.seenLive; i < live.length; i++) {
            const e = live[i];
            if (localDate(e.At) !== s.date) continue;
            const k = keyOf(e);
            if ((s.keys ??= new Set(s.out.map(keyOf))).has(k)) continue;
            if (e.AtMs < end) return false; // belongs further up: merge again
            s.keys.add(k);
            added.push(e);
            end = e.AtMs;
        }
        if (added.length) s.out = s.out.concat(added);
        s.seenLive = live.length;
        s.tail = live[live.length - 1];
        return true;
    }

    return (file: eventGameMessage[], live: eventGameMessage[], date: string): eventGameMessage[] => {
        if (last?.file === file && last.date === date && append(live)) return last.out;
        last = { file, date, seenLive: live.length, tail: live[live.length - 1], out: mergeDay(file, live, date) };
        return last.out;
    };
}

export function rowBuilder() {
    let events: eventGameMessage[] = [];
    let rows: ChatRow[] = [];
    return (next: eventGameMessage[]): ChatRow[] => {
        const n = events.length;
        let from = 0;
        if (n && next.length >= n && next[0] === events[0] && next[n - 1] === events[n - 1]) {
            // Back to a quiet gap, which no folded pair crosses.
            from = n;
            while (from > 0 && from < next.length && next[from].AtMs - next[from - 1].AtMs <= PAIR_MS) from--;
        }
        let keep = rows.length;
        while (keep > 0 && rows[keep - 1].index >= from) keep--;
        const tail = buildRows(from ? next.slice(from) : next);
        for (const r of tail) r.index += from;
        events = next;
        rows = from ? rows.slice(0, keep).concat(tail) : tail;
        return rows;
    };
}
