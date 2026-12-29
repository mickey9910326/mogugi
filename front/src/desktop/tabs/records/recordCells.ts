// What a record row and its expanded part say, shared by the web and the native view.
import { formatStartedAt, shortStartedAt, type BattleRow, type PersonalStat } from '@/lib/battleFilter';
import { formatUnixLocal, humanReadableNumber } from '@/lib/util';

export function startTime(row: BattleRow): { full: string; short: string } {
    const full = row.fightStartAt ? formatUnixLocal(row.fightStartAt) : formatStartedAt(row.startedAtLocal);
    return { full, short: shortStartedAt(full, new Date().getFullYear()) };
}

export const isBest = (row: BattleRow, stat?: PersonalStat) => !!row.ownerDps && stat?.bestFile === row.key;

export function dpsTitle(row: BattleRow, stat?: PersonalStat): string {
    if (!stat || !row.ownerDps) return row.file;
    return `同BOSS歷史：最佳 ${humanReadableNumber(stat.best)} / 平均 ${humanReadableNumber(stat.avg)}（${stat.count} 場）`;
}

export function partyRewards(row: BattleRow) {
    const party = row.rewards?.PartyChest;
    const chests = row.rewards?.Chests ?? [];
    // Members are entity ids; fall back to everyone when the party list is missing.
    const all = row.players ?? [];
    const members = party?.Members ?? [];
    const inParty = all.filter(p => members.includes(p.EntityId));
    const roster = inParty.length ? inParty : all;
    return {
        party, chests, roster,
        chestOf: (id: string) => chests.find(c => c.Owner === id),
        total: row.partySize || roster.length,
        // Rewards-only runs carry no party: list each chest under its opener.
        byChest: !roster.length,
    };
}

/** Page buttons of the pager: first and last always, 0 for a gap, at most seven slots (DPaginator's rule). */
export function pageItems(page: number, count: number): number[] {
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    if (count <= 7) return range(1, count);
    if (page <= 4) return [...range(1, 5), 0, count];
    if (page >= count - 3) return [1, 0, ...range(count - 4, count)];
    return [1, 0, page - 1, page, page + 1, 0, count];
}

/** A typed date as a datetime-local value; `clock` fills a missing time. '' for empty, null when it is no date. */
export function typedDate(text: string, clock: string): string | null {
    const t = text.trim();
    if (!t) return '';
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2}))?$/.exec(t);
    if (!m) return null;
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    const day = new Date(y, mo - 1, d);
    if (day.getMonth() !== mo - 1 || day.getDate() !== d || +(m[4] ?? 0) > 23 || +(m[5] ?? 0) > 59) return null;
    const p = (n: string | number) => String(n).padStart(2, '0');
    return `${y}-${p(mo)}-${p(d)}T${m[4] ? `${p(m[4])}:${m[5]}` : clock}`;
}

/** A date box: its text (the time only when it is not `clock`) and the month its calendar opens on. */
export function dateView(value: string, clock: string): { text: string; year: number; month: number; day: number } {
    const d = value ? new Date(value) : new Date();
    const text = value.endsWith(`T${clock}`) ? value.slice(0, 10) : value.replace('T', ' ');
    return { text, year: d.getFullYear(), month: d.getMonth() + 1, day: value ? d.getDate() : 0 };
}
