// useSourceDetail.ts — what the detail shows of the selected source.
import { computed, ref } from 'vue';
import type { ownerProfile } from '@/protocols';
import { farmText, type FarmRecord } from '@/lib/characterInfo';
import { slotLabel } from '@/lib/equipBoard';
import { isDimmed, type GearGroup, type GearRow } from '@/lib/gearModel';
import { statRows } from '@/lib/gearStats';
import { FOLDED_LISTS } from '@/vendor/gear/folds.js';
import type { Tip } from '@/lib/itemTooltip';

export interface ArcanaSkill { id: string; name: string; rank: number }

export interface SourceDetailProps {
    row?: GearRow;
    group?: GearGroup;
    /** Tooltip of the worn item, when the source is one. */
    tip: Tip | null;
    /** Tooltips of the totems, by row key. */
    totemTips?: Record<string, Tip | null>;
    /** The totems were read, so an empty list means none. */
    totemsRead?: boolean;
    farm: FarmRecord | null;
    skills: ArcanaSkill[] | null;
    runes: ownerProfile['ogham'];
    /** A snapshot or equipment arrived, so an empty slot holds nothing. */
    worn: boolean;
}

export function useSourceDetail(props: SourceDetailProps) {
    const kind = computed(() => props.group?.id ?? props.row!.key.split(':')[0]);
    const rune = computed(() => props.runes?.find(r => r.slot === props.row?.slot));
    const farmLine = computed(() => farmText(props.farm));
    const title = computed(() => {
        const { group, row } = props;
        if (group) return group.label;
        if (row!.name !== null) return row!.name;
        if (row!.slot !== undefined) return `歐甘符文 ${row!.slot}`;
        return row!.pocket !== undefined ? slotLabel(row!.pocket) : row!.label;
    });
    /** A farm row is its model or house slot, which the name of the module already tells in full. */
    function lineName(r: GearRow): string {
        if (kind.value === 'farm') return r.name ?? '農場';
        if (kind.value === 'totem') return r.name ?? r.label;
        return [r.label, r.name].filter(Boolean).join('　');
    }
    /** The name of a house slot ends in its effect, like `第 1 格：力量 +5`. */
    const SLOT_EFFECT = /^(.+)：(.+?)\s*([+-][\d.]+%?)$/;
    function line(r: GearRow) {
        const slot = r.pet ? SLOT_EFFECT.exec(lineName(r)) : null;
        // A farm row that is out says why instead of its stats.
        const stats = r.pet || (kind.value === 'farm' && r.state) ? {} : r.stats;
        const [, extra, times] = /^(.+) (\S+)$/.exec(r.extra ?? '') ?? [];
        const lines = [
            ...(slot ? [{ label: slot[2]!, value: slot[3]! }] : []),
            ...statRows(stats, r.critCap),
            ...(extra ? [{ label: extra, value: times! }] : []),
        ];
        return {
            key: r.key,
            name: slot?.[1] ?? lineName(r),
            lines,
            state: r.state ?? (lines.length || r.pet ? '' : '—'),
            dim: isDimmed(props.group!.id, r),
            tip: kind.value === 'totem' ? props.totemTips?.[r.key] : undefined,
        };
    }
    /** The rows of the selected group, each with what it gives; the pet house slots come last, under a heading. */
    const sections = computed(() => {
        const rows = props.group?.rows ?? [];
        return [
            { heading: '', rows: rows.filter(r => !r.pet).map(line) },
            { heading: '寵物小屋', rows: rows.filter(r => r.pet).map(line) },
        ].filter(s => s.rows.length);
    });
    /** Totems whose tooltip is open. */
    const openTips = ref(new Set<string>());
    function toggleTip(key: string) {
        if (!openTips.value.delete(key)) openTips.value.add(key);
    }
    /** What the folded list of the group needs; null for a group that is listed openly. */
    const folded = computed(() => {
        const { group } = props;
        return group?.rows.length && FOLDED_LISTS.includes(group.id) ? { id: group.id, count: group.rows.length, sum: group.sum, critCap: group.critCap } : null;
    });

    return { kind, rune, farmLine, title, sections, openTips, toggleTip, folded };
}
