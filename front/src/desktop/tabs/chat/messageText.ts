// The texts of one message row.
import type { ChatRow } from '@/lib/chatDisplay';

const pad = (n: number) => String(n).padStart(2, '0');
export function timeText(atMs: number): string {
    const d = new Date(atMs);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const badgeTitle = (row: ChatRow) =>
    (row.kind.id === 'other.unknown' ? `${row.e.Opcode} ${row.e.Type}` : row.kind.label);

/** Case-insensitive split so the matched part can be marked without v-html. */
export function splitMatches(text: string, q: string | undefined): { t: string; m: boolean }[] {
    const needle = q?.trim().toLowerCase();
    if (!needle) return [{ t: text, m: false }];
    const out: { t: string; m: boolean }[] = [];
    const lower = text.toLowerCase();
    let i = 0;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, i)) {
        if (at > i) out.push({ t: text.slice(i, at), m: false });
        out.push({ t: text.slice(at, at + needle.length), m: true });
        i = at + needle.length;
    }
    if (i < text.length) out.push({ t: text.slice(i), m: false });
    return out;
}
