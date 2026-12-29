// useStatInfo.ts — the stat lines as the tab groups them.
import { computed, ref, watch } from 'vue';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { statGroups, type StatGroupId } from '@/vendor/gear/columns.js';
import { fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import type { GearModel } from '@/lib/gearModel';
import { useContextMenu } from '../../ui/useContextMenu';

export interface StatInfoProps {
    totals: GearModel['totals'];
    classId: number;
    finalDamage: GearModel['finalDamage'];
    crit: GearModel['crit'];
    /** The piercing level; null when it cannot be told. */
    sharpness: number | null;
    /** The game data is still being read. */
    loading: boolean;
    version: string | null;
    /** Game data that is missing; '' when complete. */
    warning: string;
}

export function useStatInfo(props: StatInfoProps, copy: (text: string) => void) {
    const ctx = useContextMenu();

    interface Entry { key: string; label: string; value: string; partial?: string }
    const entry = (key: GearStatKey): Entry => {
        const c = GEAR_COLUMNS.find(col => col.key === key)!;
        return { key, label: c.label, value: fmtStat(key, props.totals[key].value), partial: props.totals[key].partial };
    };

    /** Beside the critical rate; empty when neither is known. The cap has what the ego weapon adds. */
    const critCap = computed(() => {
        if (!props.crit) return '';
        const { panel, cap, total } = props.crit;
        if (total === null) return panel === null ? '' : '上限未知';
        return `上限${cap.missing.length ? '至少' : ''} ${total}%`;
    });

    /** The four alchemy stats share a line, and the piercing level follows the armour pierce. */
    function lines(keys: GearStatKey[]): Entry[] {
        const alchemy = keys.filter(k => k.startsWith('alchemy')).map(entry);
        const out = keys.filter(k => !k.startsWith('alchemy')).map(entry);
        const pierce = out.findIndex(e => e.key === 'armorPierce');
        if (pierce >= 0) out.splice(pierce + 1, 0, { key: 'sharpness', label: '銳利', value: `${props.sharpness ?? '—'}` });
        if (alchemy.length) {
            out.push({
                key: 'alchemy', label: '鍊金術傷害（火／水／風／土）', value: alchemy.map(e => e.value).join('／'),
                partial: alchemy[0]!.partial,
            });
        }
        return out;
    }
    const keysOf = computed(() => Object.fromEntries(statGroups(arcanaOf(props.classId)).map(g => [g.id, g.keys])) as
        Record<StatGroupId, GearStatKey[]>);
    const groups = computed(() => {
        const { headline, damage, attributes, pools, defence } = keysOf.value;
        return [[...headline.map(entry), ...lines(damage)], ...[attributes, pools, defence].map(lines)];
    });
    const others = computed(() => keysOf.value.others);
    const othersOpen = ref(loadSetting('equipmentOtherStats', false, (v): v is boolean => typeof v === 'boolean'));
    watch(othersOpen, v => saveSetting('equipmentOtherStats', v));
    /** A value may be over a cap that was not read, so it is not capped. */
    const capsUnknown = computed(() => Object.values(props.totals).some(t => t.capUnknown));

    function menu(e: MouseEvent, s: Pick<Entry, 'label' | 'value'>) {
        ctx.open(e, [{ label: '複製數值', action: () => copy(`${s.label} ${s.value}`) }]);
    }

    return { critCap, lines, groups, others, othersOpen, capsUnknown, menu };
}
