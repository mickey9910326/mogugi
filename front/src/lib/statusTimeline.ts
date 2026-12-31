import { toRaw } from 'vue';
import type { EntityConditionState } from '@/eventActor';
import { activeSeconds, type Span } from './activeDps';
import type { ResolveAttacker } from './conditionTimeline';
import { canonCC } from './effectTimeline';

// Segments closer than this are one refresh, not a gap.
export const MERGE_GAP_SEC = 0.05;

/** One continuous span of a status; by is the applier name, '' when unknown. */
export interface StatusSeg { a: number; b: number; by: string }

/** The spans of every status in one pass over the history, by the id it counts as. */
export function allSegments(history: EntityConditionState[], resolve: ResolveAttacker, endSec: number): Map<number, StatusSeg[]> {
    const out = new Map<number, StatusSeg[]>();
    const open = new Map<number, StatusSeg>();
    const names = new Map<string, string>();
    const nameOf = (id: string) => {
        if (!names.has(id)) names.set(id, resolve(id).name);
        return names.get(id)!;
    };
    const close = (id: number, s: StatusSeg) => {
        const list = out.get(id);
        const last = list?.[list.length - 1];
        if (last && s.a - last.b <= MERGE_GAP_SEC) last.b = Math.max(last.b, s.b);
        else if (list) list.push(s);
        else out.set(id, [s]);
    };
    // The states are plain records; read through a reactive proxy, a long history takes seconds.
    for (const { At, List } of toRaw(history).map(x => toRaw(x))) {
        const now = new Set<number>();
        for (const c of toRaw(List)) {
            // Aliases (913 for 912 …) count as the id they merge into, like the battle tab.
            const id = canonCC(c.CCId);
            if (now.has(id)) continue;
            now.add(id);
            if (!open.has(id)) open.set(id, { a: At, b: endSec, by: c.AttackerId ? nameOf(c.AttackerId) : '' });
        }
        for (const [id, s] of open) {
            if (now.has(id)) continue;
            s.b = At;
            close(id, s);
            open.delete(id);
        }
    }
    for (const [id, s] of open) close(id, s);
    return out;
}

export function segmentsOf(history: EntityConditionState[], ccId: number, resolve: ResolveAttacker, endSec: number): StatusSeg[] {
    return allSegments(history, resolve, endSec).get(canonCC(ccId)) ?? [];
}

function clip(segs: StatusSeg[], win: Span): StatusSeg[] {
    const out: StatusSeg[] = [];
    for (const s of segs) {
        const a = Math.max(s.a, win[0]);
        const b = Math.min(s.b, win[1]);
        if (b > a) out.push({ a, b, by: s.by });
    }
    return out;
}

/** Spans between adjacent segments, minus invincible time; only those longer than MERGE_GAP_SEC. */
export function gapsOf(segs: StatusSeg[], win: Span, invincible: Span[]): Span[] {
    const cs = clip(segs, win);
    const out: Span[] = [];
    for (let i = 1; i < cs.length; i++) {
        let pieces: Span[] = [[cs[i - 1].b, cs[i].a]];
        for (const [x, y] of invincible) {
            pieces = pieces.flatMap(([a, b]): Span[] => {
                if (y <= a || x >= b) return [[a, b]];
                const r: Span[] = [];
                if (x > a) r.push([a, x]);
                if (y < b) r.push([y, b]);
                return r;
            });
        }
        for (const p of pieces) if (p[1] - p[0] > MERGE_GAP_SEC) out.push(p);
    }
    return out;
}

export interface StatusStats {
    n: number;
    covAll: number;
    covActive: number | null;
    maxGap: number | null;
    first: number | null;
}

export function statusStats(segs: StatusSeg[], win: Span, excluded: Span[], invincible: Span[]): StatusStats {
    const cs = clip(segs, win);
    const winLen = win[1] - win[0];
    let on = 0;
    let onExcluded = 0;
    for (const s of cs) {
        on += s.b - s.a;
        for (const [x, y] of excluded) onExcluded += Math.max(0, Math.min(s.b, y) - Math.max(s.a, x));
    }
    const denom = activeSeconds([win], excluded);
    const gaps = gapsOf(segs, win, invincible);
    return {
        n: cs.length,
        covAll: winLen > 0 ? on / winLen : 0,
        covActive: denom > 0 ? (on - onExcluded) / denom : null,
        maxGap: gaps.length ? Math.max(...gaps.map(g => g[1] - g[0])) : null,
        first: cs.length ? cs[0].a : null,
    };
}
