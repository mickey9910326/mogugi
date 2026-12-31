import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    clientOptions, distinctOptions, dungeonDisplayName, humanReadableBytes, totalSizeBytes, flattenBattles, mergeBattleCols, moveBattleCol, personalStats,
    type BattleColState, type BattleRecord, type BattleRow, type BattleSortKey,
    type ClearedFilterValue,
} from '@/lib/battleFilter';
import {
    BATTLE_COL_LABELS, PAGE_SIZE_CHOICES, createArmedConfirm, paginate, parsePageSize, pipeline,
} from '@/lib/battleRecordsView';
import { LicenseRequiredError } from '@/lib/configApi';
import { LONG_CODE, gearPageUrl } from '@/lib/gearCode';
import { openExternal } from '@/lib/openExternal';
import { recordGearCode, type RecordGear } from '@/lib/recordGear';
import { recordsItemFilter, rowHasItem } from '@/lib/recordsItemFilter';
import { rewardItemName } from '@/lib/itemName';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { useApiFetch } from '../../apiFetch';
import { useLicenseGuard, useSession, useTabSwitch } from '../../session';
import { useContextMenu, type MenuItem } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';

type Option = { value: string; title: string };

/** State and actions of the records tab, shared by the web and the native view. */
export function useRecordsTab() {
    const apiFetch = useApiFetch();
    const session = useSession();
    const guard = useLicenseGuard();
    const switchTab = useTabSwitch();
    const toast = useToast();
    const ctx = useContextMenu();

    const battles = ref<BattleRecord[]>([]);
    // Starts true so the first frame shows loading, not the empty-state text.
    const loading = ref(true);
    const error = ref<string | null>(null);

    const codeFilter = ref('');
    const bossFilter = ref('');
    const playerFilter = ref('');
    const clearedFilter = ref('');
    const clientFromFilter = ref('');
    const clientToFilter = ref('');
    const fromInput = ref('');
    const toInput = ref('');
    const pageSizeText = ref('50');
    const page = ref(1);
    const sort = ref<{ key: BattleSortKey; dir: 'asc' | 'desc' }>({ key: 'startedAt', dir: 'desc' });

    const CLEARED_ITEMS: Option[] = [
        { value: 'cleared', title: '通關' },
        { value: 'notCleared', title: '未通關' },
        { value: 'unknown', title: '未知' },
    ];
    const toItems = (xs: string[]): Option[] => xs.map(v => ({ value: v, title: v }));
    const codeItems = computed<Option[]>(() => distinctOptions(battles.value, v => v.code)
        .map(code => ({ value: code, title: dungeonDisplayName(code) })));
    const playerItems = computed(() => toItems(distinctOptions(battles.value, v => v.player)));
    // Boss name is per-fight, so options come from the flattened rows.
    const bossItems = computed(() => toItems(distinctOptions(
        flattenBattles(battles.value).filter(r => r.bossName), v => v.bossName ?? '')));
    const clientItems = computed(() => toItems(clientOptions(battles.value)));
    const pageSizeItems = PAGE_SIZE_CHOICES.map(v => ({ value: v, title: v }));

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
            const data = await res.json();
            // Fights never change; proxies over hundreds of them cost the native UI tens of MB.
            battles.value = ((data.battles ?? []) as BattleRecord[]).map(b => (b.fights ? { ...b, fights: markRaw(b.fights) } : b));
        } catch (e) {
            if (e instanceof LicenseRequiredError) return;
            console.error('battles fetch failed', e);
            battles.value = [];
            error.value = '無法載入戰鬥紀錄，請稍後再試。';
        } finally {
            loading.value = false;
        }
    }

    const rows = computed(() => pipeline(battles.value, {
        code: codeFilter.value || null,
        player: playerFilter.value || null,
        bossName: bossFilter.value || null,
        cleared: (clearedFilter.value || null) as ClearedFilterValue | null,
        from: fromInput.value || null,
        to: toInput.value || null,
        clientFrom: clientFromFilter.value || null,
        clientTo: clientToFilter.value || null,
    }, sort.value).filter(r => recordsItemFilter.value === null || rowHasItem(r, recordsItemFilter.value)));
    const itemChipName = computed(() => recordsItemFilter.value === null ? ''
        : rewardItemName(recordsItemFilter.value.itemClass, recordsItemFilter.value.enchant));
    // Same basis as the size: files that still have a visible row.
    const fileCount = computed(() => new Set(rows.value.map(r => r.file)).size);
    const sizeText = computed(() => humanReadableBytes(totalSizeBytes(rows.value)));

    const pageSize = computed(() => parsePageSize(pageSizeText.value));
    watch(pageSize, () => { page.value = 1; });
    watch(recordsItemFilter, () => { page.value = 1; });
    // The page model is not reset on filter changes, only clamped when slicing.
    const paged = computed(() => paginate(rows.value, pageSize.value, page.value));

    // Personal best/avg over the whole unfiltered history.
    const stats = computed(() => personalStats(flattenBattles(battles.value)));

    // --- columns ---
    const isAny = (_v: unknown): _v is unknown => true;
    const colState = ref<BattleColState[]>(mergeBattleCols(loadSetting<unknown>('recordsColumns', null, isAny) as BattleColState[] | null));
    watch(colState, v => saveSetting('recordsColumns', v), { deep: true });
    const colMenuOpen = ref(false);
    const colItems = computed(() => colState.value.map(c => ({
        key: c.key, label: BATTLE_COL_LABELS[c.key], checked: c.visible,
    })));
    const onColReorder = (from: number, to: number) => { colState.value = moveBattleCol(colState.value, from, to); };
    const onColToggle = (key: string | number) => {
        colState.value = colState.value.map(c => (c.key === key ? { ...c, visible: !c.visible } : c));
    };

    const SORTABLE = new Set<string>(['startedAt', 'duration', 'dps']);
    const columns = computed(() => [
        ...colState.value.filter(c => c.visible).map(c => ({
            key: c.key,
            title: BATTLE_COL_LABELS[c.key],
            sortable: SORTABLE.has(c.key),
            align: (['dps', 'activeDps', 'partySize'].includes(c.key) ? 'right' : 'left') as 'left' | 'right',
        })),
        { key: 'actions', title: '', width: '150px' },
    ]);
    const sortBy = computed(() => [{ key: sort.value.key, order: sort.value.dir }]);
    function onSortBy(v: { key: string; order: 'asc' | 'desc' }[]) {
        const s = v[0];
        if (s) sort.value = { key: s.key as BattleSortKey, dir: s.order };
    }

    // --- expand / notes ---
    const expanded = ref<string[]>([]);
    function toggleExpand(key: string) {
        expanded.value = expanded.value.includes(key)
            ? expanded.value.filter(k => k !== key)
            : [...expanded.value, key];
    }
    const noteDraft = ref<Record<string, string>>({});
    async function saveNote(file: string, note: string) {
        try {
            const res = await apiFetch('/api/battles/note?file=' + encodeURIComponent(file), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note }),
            });
            if (!res.ok) throw new Error(String(res.status));
            const rec = battles.value.find(b => b.file === file);
            if (rec) rec.note = note;
            delete noteDraft.value[file];
        } catch (e) {
            if (e instanceof LicenseRequiredError) return;
            console.error('save note failed', e);
            toast.show('筆記儲存失敗，請稍後再試。');
        }
    }

    // --- row actions ---
    const loadingFile = ref('');
    async function loadRecord(file: string) {
        loadingFile.value = file;
        try {
            await session.loadBattleRecord(file);
            switchTab('battle');
        } catch (e) {
            if (guard(e)) return;
            console.error('load record failed', e);
            toast.show('載入紀錄失敗，請稍後再試。');
        } finally {
            loadingFile.value = '';
        }
    }
    async function revealRecord(file: string) {
        try {
            await apiFetch('/api/battles/reveal?file=' + encodeURIComponent(file), { method: 'POST' });
        } catch (e) {
            if (!(e instanceof LicenseRequiredError)) console.error('reveal failed', e);
        }
    }

    // Two-step delete: the first click arms, a second within 4s deletes.
    const armedKey = ref('');
    const armed = createArmedConfirm(4000, k => { armedKey.value = k; });
    onBeforeUnmount(() => armed.disarm());
    async function deleteRecord(file: string) {
        armed.disarm();
        try {
            const res = await apiFetch('/api/battles/delete?file=' + encodeURIComponent(file), { method: 'POST' });
            if (!res.ok) throw new Error(String(res.status));
            battles.value = battles.value.filter(b => b.file !== file);
        } catch (e) {
            if (e instanceof LicenseRequiredError) return;
            console.error('delete failed', e);
            toast.show('刪除失敗，請稍後再試。');
        }
    }
    function onDeleteClick(file: string) {
        if (armed.isArmed(file)) void deleteRecord(file);
        else {
            armed.arm(file);
            const n = battles.value.find(b => b.file === file)?.fights?.length ?? 0;
            toast.show(`再按一次會刪除整個檔案${n > 1 ? `（含同檔的 ${n} 場）` : ''}，可從資源回收桶救回。`);
        }
    }

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.show('已複製');
        } catch {
            toast.show('複製失敗');
        }
    }

    /** The code of the gear the character had on entering the dungeon; '' when it cannot be had. */
    async function gearCode(row: BattleRow): Promise<string> {
        if (!row.gearAt) return '';
        try {
            const res = await apiFetch(`/api/battles/gear?file=${encodeURIComponent(row.file)}&at=${row.gearAt}`);
            if (!res.ok) throw new Error(String(res.status));
            return await recordGearCode(await res.json() as RecordGear);
        } catch (e) {
            if (e instanceof LicenseRequiredError) return '';
            console.error('gear code failed', e);
            toast.show('讀不到這場的裝備代碼，請稍後再試。');
            return '';
        }
    }
    async function copyGear(row: BattleRow) {
        const code = await gearCode(row);
        if (code) await copy(code);
    }
    async function openGear(row: BattleRow) {
        const code = await gearCode(row);
        if (!code) return;
        if (code.length > LONG_CODE) toast.show('代碼太長，網頁可能打不開。請改用「複製裝備代碼」後到網頁貼上。');
        openExternal(gearPageUrl(code));
    }

    function rowMenu(row: BattleRow, e: MouseEvent) {
        const isOpen = expanded.value.includes(row.key);
        const items: MenuItem[] = [
            { label: isOpen ? '收合隊友與筆記' : '展開隊友與筆記', icon: 'mdi-chevron-down', action: () => toggleExpand(row.key) },
            { label: '載入並切到戰鬥分頁', icon: 'mdi-chart-box', action: () => void loadRecord(row.file) },
            { label: '開啟檔案位置', icon: 'mdi-folder-open', action: () => void revealRecord(row.file) },
            armed.isArmed(row.file)
                ? { label: '確認刪除（整個檔案）', icon: 'mdi-delete-alert', danger: true, action: () => void deleteRecord(row.file) }
                : {
                    label: '刪除（移到資源回收桶）', icon: 'mdi-delete-outline', danger: true,
                    action: () => { armed.arm(row.file); toast.show('4 秒內再按一次刪除以確認'); },
                },
            'divider',
            { label: '複製裝備代碼', icon: 'mdi-content-copy', disabled: !row.gearAt, action: () => void copyGear(row) },
            { label: '在網頁開啟裝備', icon: 'mdi-open-in-new', disabled: !row.gearAt, action: () => void openGear(row) },
            'divider',
            { label: '複製檔名', icon: 'mdi-content-copy', action: () => void copy(row.file) },
            { label: '複製角色名', icon: 'mdi-content-copy', action: () => void copy(row.player) },
            { label: '複製 BOSS 名稱', icon: 'mdi-content-copy', disabled: !row.bossName, action: () => void copy(row.bossName ?? '') },
            { label: '複製筆記', icon: 'mdi-content-copy', disabled: !row.note, action: () => void copy(row.note ?? '') },
            'divider',
            { label: '只看這個副本', icon: 'mdi-filter', action: () => { codeFilter.value = row.code; } },
            { label: '只看這個 BOSS', icon: 'mdi-filter', disabled: !row.bossName, action: () => { bossFilter.value = row.bossName ?? ''; } },
            { label: '只看這個角色', icon: 'mdi-filter', action: () => { playerFilter.value = row.player; } },
        ];
        ctx.open(e, items);
    }

    onMounted(reload);

    return {
        battles, loading, error, codeFilter, bossFilter, playerFilter, clearedFilter, clientFromFilter, clientToFilter,
        fromInput, toInput, pageSizeText, page, sort, CLEARED_ITEMS, codeItems, playerItems, bossItems,
        clientItems, pageSizeItems, reload, rows, itemChipName, fileCount, sizeText, paged, stats,
        colState, colMenuOpen, colItems, onColReorder, onColToggle, columns, sortBy, onSortBy, expanded,
        toggleExpand, noteDraft, saveNote, loadingFile, loadRecord, revealRecord, armedKey, onDeleteClick, rowMenu, copyGear, openGear,
    };
}
