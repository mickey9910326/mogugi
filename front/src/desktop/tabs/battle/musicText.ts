import type { MusicBuffCell } from '@/lib/musicBuff';
import { formatMinSec } from '@/lib/util';

const pctText = (p: number) => `${p.toFixed(1)}%`;
const overplayed = (cell: MusicBuffCell) => cell.kind === 'present' && cell.runs.length >= 3;

/** The first and last value only; every run with its span goes in the tooltip. */
export function musicValueText(cell: MusicBuffCell): string {
    if (cell.kind !== 'present') return '';
    const { runs } = cell;
    const last = runs[runs.length - 1];
    const text = runs.length === 1 ? pctText(last.pct) : `${pctText(runs[0].pct)} → ${pctText(last.pct)}`;
    return overplayed(cell) ? `${text} 😠` : text;
}

/** Ranges are m:ss from `origin` (the fight start), like the chart axis. */
export function musicTip(cell: MusicBuffCell, origin: number, bard: boolean): string | undefined {
    if (cell.kind !== 'present') return undefined;
    const rangeText = (r: [number, number]) => `${formatMinSec(r[0] - origin)}~${formatMinSec(r[1] - origin)}`;
    const { runs, coverage } = cell;
    const parts = [`音樂增益，覆蓋 ${(100 * coverage).toFixed(1)}%`, ...runs.map(r => `${pctText(r.pct)}　${rangeText(r.range)}`)];
    if (overplayed(cell)) parts.push(bard ? '你隊友為什麼不續音樂' : '為什麼不續音樂、為什麼要死');
    return parts.join('\n');
}
