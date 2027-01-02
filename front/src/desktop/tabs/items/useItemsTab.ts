import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import {
    buildItemIndex, parseSearchQuery, type ExcludeColumn, type ExcludeEntry, type Holder, type IndexEntity,
} from '@/lib/itemIndex';
import { isRelicPocket } from '@/lib/itemTooltip';
import {
    DEFAULT_COLS, ITEM_COLUMNS, buildSearchCache, cellText, csvFileName, distinct, filterHolders, mergeItemColumnOrder, mergeNewDefaultCols,
    parseVisibleCols, searchError, storageText, type ItemRow,
} from '@/lib/itemIndexView';
import { PAGE_SIZE_CHOICES, parsePageSize } from '@/lib/battleRecordsView';
import { buildCsv, type SortSpec } from '@/lib/csvExport';
import { LicenseRequiredError } from '@/lib/configApi';
import { loadSetting, saveSetting, settingsStorage } from '@/lib/settingsStorage';
import { makeTooltipDeps } from '@/lib/tooltipDeps';
import {
    db, enchantInfoMap, enchantNameMap, itemNameMap, itemUpgradeMap, manualFormMap, metalwareMap,
} from '@/store';
import { useApiFetch } from '../../apiFetch';
import { useContextMenu, type MenuItem } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';

const RIGHT = new Set(['itemId', 'qty', 'pocket', 'bagPocket']);

/** The next sort after a header click: asc > desc > off; `stack` (Shift) keeps the other keys. */
export function cycleSort(cur: SortSpec[], key: string, stack: boolean): SortSpec[] {
    const prev = cur.find(s => s.key === key)?.order;
    const next = prev === undefined ? 'asc' : prev === 'asc' ? 'desc' : undefined;
    const others = stack ? cur.filter(s => s.key !== key) : [];
    if (!next) return others;
    const spec: SortSpec = { key, order: next };
    if (!stack) return [spec];
    return prev ? cur.map(s => (s.key === key ? spec : s)) : [...cur, spec];
}

/** State and actions of the items tab, shared by the web and the native view. */
export function useItemsTab() {
    const apiFetch = useApiFetch();
    const ctx = useContextMenu();
    const toast = useToast();

    // Replaced whole on reload; deep proxies would cost memory on thousands of items.
    const holders = shallowRef<Holder[]>([]);
    const itemDescMap = shallowRef<Record<number, string>>({});
    // Starts true so the first frame shows loading, not the empty-state text.
    const loading = ref(true);
    const error = ref<string | null>(null);

    const query = ref('');
    const entityFilter = ref<(string | number)[]>([]);
    const masterFilter = ref<(string | number)[]>([]);
    const storageFilter = ref<(string | number)[]>([]);
    const sortBy = ref<SortSpec[]>([]);
    const pageSizeText = ref('50');
    const pageSize = computed(() => parsePageSize(pageSizeText.value));
    const page = ref(1);

    const deps = computed(() => makeTooltipDeps({
        itemNameMap: itemNameMap.value,
        enchantNameMap: enchantNameMap.value,
        enchantInfoMap: enchantInfoMap.value,
        metalwareMap: metalwareMap.value,
        manualFormMap: manualFormMap.value,
        itemUpgradeMap: itemUpgradeMap.value,
        itemDescMap: itemDescMap.value,
    }));

    async function reload() {
        loading.value = true;
        error.value = null;
        try {
            const res = await apiFetch('/api/item-index');
            if (!res.ok) throw new Error(String(res.status));
            const data: IndexEntity[] = await res.json();
            const next: Holder[] = [];
            for (const hs of buildItemIndex(data).values()) next.push(...hs);
            // Relic slots (32-35) keep their fixed effect in the item description.
            const relicIds = new Set<number>();
            for (const e of data) for (const it of e.items) if (isRelicPocket(it.pocket)) relicIds.add(it.id);
            try {
                itemDescMap.value = relicIds.size ? await db.value.getItemDescriptions([...relicIds]) : {};
            } catch (e) {
                console.warn('relic descriptions unavailable', e);
                itemDescMap.value = {};
            }
            holders.value = next;
        } catch (e) {
            if (e instanceof LicenseRequiredError) return;
            console.error('item-index fetch failed', e);
            error.value = '無法載入物品索引，請稍後再試。';
        } finally {
            loading.value = false;
        }
    }

    const entityCount = computed(() => new Set(holders.value.map(h => h.entity)).size);
    const itemKindCount = computed(() => new Set(holders.value.map(h => h.id)).size);

    // Search text walks enchant/metalware tables; cache it so keystrokes stay cheap.
    const searchCache = computed(() => buildSearchCache(holders.value, deps.value));
    const entityNames = computed(() => distinct(holders.value, h => h.entity));
    const masterNames = computed(() => distinct(holders.value, h => h.master));
    const storageNames = computed(() => distinct(holders.value, h => storageText(h)));
    const pageSizeItems = PAGE_SIZE_CHOICES.map(v => ({ value: v, title: v }));
    const queryError = computed(() => searchError(query.value));

    // --- excludes, for this session ---
    const excludes = ref<ExcludeEntry[]>([]);
    function addExclude(col: ExcludeColumn, value: string) {
        if (!value || excludes.value.some(e => e.col === col && e.value === value)) return;
        excludes.value = [...excludes.value, { col, value }];
    }
    const removeExclude = (i: number) => { excludes.value = excludes.value.filter((_, j) => j !== i); };

    // --- columns ---
    // A hand-edited config may hold anything here; a non-list reads as never seen.
    const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
    const savedCols = settingsStorage.getItem('itemsColumns');
    const merged = savedCols
        ? mergeNewDefaultCols(parseVisibleCols(savedCols), loadSetting<string[] | null>('itemsColumnsSeen', null, isStringList))
        : null;
    const visibleCols = ref<string[]>(merged ? merged.cols : parseVisibleCols(null));
    saveSetting('itemsColumnsSeen', merged ? merged.seen : ITEM_COLUMNS.map(c => c.key));
    watch(visibleCols, v => saveSetting('itemsColumns', v, DEFAULT_COLS), { deep: true });
    const toggleCol = (key: string, on: boolean) => {
        visibleCols.value = on ? [...visibleCols.value, key] : visibleCols.value.filter(k => k !== key);
    };
    // mergeItemColumnOrder does the real validation.
    const anyValue = (_v: unknown): _v is unknown => true;
    const colOrder = ref(mergeItemColumnOrder(loadSetting<unknown>('itemsColumnOrder', null, anyValue)));
    watch(colOrder, v => saveSetting('itemsColumnOrder', v, ITEM_COLUMNS.map(c => c.key)), { deep: true });
    const colByKey = new Map(ITEM_COLUMNS.map(c => [c.key, c]));
    const colItems = computed(() => colOrder.value.map(k => ({
        key: k,
        label: colByKey.get(k)!.title,
        checked: visibleCols.value.includes(k),
    })));
    function onColReorder(from: number, to: number) {
        const keys = [...colOrder.value];
        const [k] = keys.splice(from, 1);
        keys.splice(to, 0, k);
        colOrder.value = keys;
    }
    function resetCols() {
        colOrder.value = ITEM_COLUMNS.map(c => c.key);
        visibleCols.value = [...DEFAULT_COLS];
    }
    const columns = computed(() => colOrder.value
        .filter(k => visibleCols.value.includes(k))
        .map(k => colByKey.get(k)!)
        .map(c => ({ ...c, sortable: true, align: RIGHT.has(c.key) ? 'right' as const : 'left' as const })));

    // --- rows ---
    const matched = computed(() => {
        const kind = parseSearchQuery(query.value ?? '').kind;
        return filterHolders(holders.value, {
            query: query.value,
            entity: entityFilter.value.map(String),
            master: masterFilter.value.map(String),
            storage: storageFilter.value.map(String),
            excludes: excludes.value,
            deps: deps.value,
            searchCache: kind === 'text' || kind === 'regex' ? searchCache.value : undefined,
        });
    });
    watch([pageSize, query, entityFilter, masterFilter, storageFilter, excludes, sortBy], () => { page.value = 1; }, { deep: true });
    function rangeTextOf(n: number, current: number) {
        const size = pageSize.value;
        if (!n) return '0 筆';
        if (!size) return `共 ${n} 筆`;
        const from = (current - 1) * size + 1;
        return `${from}–${Math.min(n, from + size - 1)} / ${n} 筆`;
    }

    /** The file of 匯出 CSV, from the rows as the table sorts them. */
    function csvOf(rows: ItemRow[]) {
        const cols = columns.value;
        const body = rows.map(r => cols.map(c => cellText(r, c.key)));
        return { name: csvFileName(new Date()), text: buildCsv(cols.map(c => c.title), body) };
    }

    // --- context menu ---
    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.show('已複製');
        } catch {
            toast.show('複製失敗');
        }
    }
    const only = (target: { value: (string | number)[] }, v: string) => {
        if (!target.value.includes(v)) target.value = [...target.value, v];
    };
    function rowMenu(row: ItemRow, e: MouseEvent) {
        const tsv = () => columns.value.map(c => cellText(row, c.key)).join('\t');
        const items: MenuItem[] = [
            { label: '複製物品名', icon: 'mdi-content-copy', action: () => void copy(row.item) },
            { label: '複製物品 ID', icon: 'mdi-content-copy', action: () => void copy(String(row.itemId)) },
            { label: '複製角色名', icon: 'mdi-content-copy', action: () => void copy(row.entity) },
            { label: '複製主人', icon: 'mdi-content-copy', disabled: !row.master, action: () => void copy(row.master) },
            { label: '複製此列', icon: 'mdi-content-copy', action: () => void copy(tsv()) },
            'divider',
            { label: '加入排除：此物品', icon: 'mdi-minus-circle-outline', action: () => addExclude('item', row.item) },
            { label: '加入排除：此角色', icon: 'mdi-minus-circle-outline', action: () => addExclude('entity', row.entity) },
            { label: '加入排除：此存放處', icon: 'mdi-minus-circle-outline', action: () => addExclude('storage', row.storage) },
            'divider',
            { label: '只看此角色', icon: 'mdi-filter', action: () => only(entityFilter, row.entity) },
            { label: '只看此主人', icon: 'mdi-filter', disabled: !row.master, action: () => only(masterFilter, row.master) },
            { label: '只看此存放處', icon: 'mdi-filter', action: () => only(storageFilter, row.storage) },
            { label: '以此 ID 搜尋', icon: 'mdi-magnify', action: () => { query.value = String(row.itemId); } },
        ];
        ctx.open(e, items);
    }
    function chipMenu(e: MouseEvent, i: number) {
        ctx.open(e, [{ label: '移除排除', icon: 'mdi-close', action: () => removeExclude(i) }]);
    }

    onMounted(reload);

    return {
        holders, loading, error, reload, entityCount, itemKindCount,
        query, queryError, entityFilter, masterFilter, storageFilter, entityNames, masterNames, storageNames,
        excludes, addExclude, removeExclude,
        visibleCols, toggleCol, colItems, onColReorder, resetCols, columns,
        deps, searchCache, matched, sortBy, pageSize, pageSizeText, pageSizeItems, page, rangeTextOf, csvOf, rowMenu, chipMenu,
    };
}
