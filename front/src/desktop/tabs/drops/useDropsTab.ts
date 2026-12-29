import { computed, onMounted, ref, shallowRef } from 'vue';
import {
    distinctOptions, dungeonDisplayName, flattenBattles, toLocalRFC3339, type BattleRecord,
} from '@/lib/battleFilter';
import { aggregateDrops, type DropLine } from '@/lib/dropStats';
import { LicenseRequiredError } from '@/lib/configApi';
import { recordsItemFilter } from '@/lib/recordsItemFilter';
import { useApiFetch } from '../../apiFetch';
import { useTabSwitch } from '../../session';

type Option = { value: string; title: string };

/** State and actions of the drops tab, shared by the web and the native view. */
export function useDropsTab() {
    const apiFetch = useApiFetch();
    const switchTab = useTabSwitch();

    const battles = shallowRef<BattleRecord[]>([]);
    const loading = ref(true);
    const error = ref<string | null>(null);

    const dungeon = ref('');
    const boss = ref('');
    const source = ref('');
    const sinceInput = ref('');

    const SOURCE_ITEMS: Option[] = [
        { value: 'party', title: '隊伍寶箱' },
        { value: 'chest', title: '個人寶箱' },
    ];
    const rows = computed(() => flattenBattles(battles.value));
    const dungeonItems = computed<Option[]>(() => distinctOptions(battles.value, v => v.code)
        .map(code => ({ value: code, title: dungeonDisplayName(code) })));
    const bossItems = computed<Option[]>(() => distinctOptions(rows.value.filter(r => r.bossName), v => v.bossName ?? '')
        .map(v => ({ value: v, title: v })));

    const stats = computed(() => aggregateDrops(rows.value, {
        dungeon: dungeon.value || undefined,
        boss: boss.value || undefined,
        source: (source.value || 'all') as 'party' | 'chest' | 'all',
        since: toLocalRFC3339(sinceInput.value || null),
    }));
    const maxOcc = computed(() => Math.max(1, ...stats.value.lines.map(l => l.occurrences)));

    function pick(l: DropLine) {
        recordsItemFilter.value = { itemClass: l.itemClass, ...(l.enchant ? { enchant: l.enchant } : {}) };
        switchTab('records');
    }

    async function reload() {
        loading.value = true;
        error.value = null;
        try {
            const res = await apiFetch('/api/battles');
            if (!res.ok) {
                battles.value = [];
                error.value = '無法載入戰鬥紀錄，請稍後再試。';
                return;
            }
            battles.value = (await res.json()).battles ?? [];
        } catch (e) {
            if (e instanceof LicenseRequiredError) return;
            console.error('drops fetch failed', e);
            battles.value = [];
            error.value = '無法載入戰鬥紀錄，請稍後再試。';
        } finally {
            loading.value = false;
        }
    }
    onMounted(reload);

    return { battles, loading, error, dungeon, boss, source, sinceInput, SOURCE_ITEMS,
        dungeonItems, bossItems, stats, maxOcc, pick, reload };
}
