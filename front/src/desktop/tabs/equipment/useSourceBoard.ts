// useSourceBoard.ts — the rows of the source board around the worn items.
import { computed } from 'vue';
import type { ownerProfile } from '@/protocols';
import type { BoardCell } from '@/lib/equipBoard';
import { farmText, type FarmRecord } from '@/lib/characterInfo';
import type { CircleInfo } from '@/lib/magicCircles';
import { OTHER_SOURCES, type GearGroup } from '@/lib/gearModel';
import { statLines } from '@/lib/gearStats';
import type { GroupId } from '@/vendor/gear/total.js';

export interface SourceBoardProps {
    cells: BoardCell[];
    groups: GearGroup[];
    selected: string;
    farm: FarmRecord | null;
    circles: CircleInfo | null;
    runes: ownerProfile['ogham'];
    /** The snapshot and its totems were read, so an empty list means none. */
    read: boolean;
    /** A snapshot or equipment arrived, so an empty slot holds nothing. */
    worn: boolean;
    /** The game data is still loading, so a rune's name is not known yet. */
    loading: boolean;
}

export function useSourceBoard(props: SourceBoardProps) {
    const main = computed(() => props.cells.filter(c => c.area));
    const rows = computed(() => {
        const pick = (pockets: number[]) => pockets.map(p => props.cells.find(c => c.pocket === p)!);
        return [
            { label: '遺物', cells: pick([32, 33, 34, 35]) },
            { label: '回音石', cells: pick([62, 63, 64]) },
            { label: '威光、星塵', cells: pick([51, 54]) },
        ];
    });

    const group = (id: GroupId) => props.groups.find(g => g.id === id)!;
    const runeSlots = computed(() => group('ogham').rows.map(r => {
        const rune = props.runes?.find(x => x.slot === r.slot);
        return {
            id: r.key, label: `歐甘符文 ${r.slot}`,
            value: !props.runes ? '—' : rune ? (r.name ?? (props.loading ? '—' : `#${rune.kind}`)) : '無',
            extra: rune ? `等級 ${rune.level}` : '',
        };
    }));
    const circleText = computed(() => {
        if (!props.circles) return '沒有資料';
        if (props.loading) return '—';
        const [first] = props.circles.sets;
        if (!first) return '無';
        return first.chosen ? `第 ${first.no} 組，${first.cells.length} 個效果` : props.circles.unchosen;
    });
    const farmState = computed(() => farmText(props.farm));
    const totemText = computed(() => props.read && !group('totem').rows.length ? '無' : summary(group('totem')));
    // At most three stats of the group.
    function summary({ sum }: GearGroup): string {
        const lines = statLines(sum);
        return lines.slice(0, 3).join('、') + (lines.length > 3 ? '…' : '') || '—';
    }
    // The event and blessing groups exist only while the character has one.
    const others = computed(() => OTHER_SOURCES.flatMap(id => {
        const g = props.groups.find(x => x.id === id);
        return g ? [{ id, label: g.label, value: summary(g) }] : [];
    }));

    return { main, rows, runeSlots, circleText, farmState, totemText, summary, group, others };
}
