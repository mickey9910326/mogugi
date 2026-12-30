import { computed, ref } from 'vue';
import { paginate } from '@/lib/battleRecordsView';
import { sortRows } from '@/lib/csvExport';
import { rowOf, type ItemRow } from '@/lib/itemIndexView';
import { buildTip } from '@/lib/itemTooltip';
import { pageItems } from '@/desktop/tabs/records/recordCells';
import { cycleSort, useItemsTab } from '@/desktop/tabs/items/useItemsTab';
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import { useToast } from '@/desktop/ui/useToast';
import { at } from '../menus';
import { onActions, publish } from '../view';
import { tipLines } from './equipment';
import type { TabSetup } from './index';

/** Text width in the table's font, enough to size a column without asking the window. */
const textWidth = (s: string) => {
    let w = 0;
    for (let i = 0; i < s.length; i++) w += s.charCodeAt(i) > 0x2e7f ? 15 : 8.7;
    return Math.ceil(w);
};
const CELL_PAD = 16;
const EX_WIDTH = 22;
const ITEM_LEAST = 220;
const EXCLUDABLE = new Set(['item', 'entity', 'storage']);
/** Options drawn in a filter list; the rest are reached by typing. */
const LIST_LIMIT = 300;

/** Fits the columns into `room` as a browser's table does: spare width is shared, else the widest wrap. */
function fit(natural: number[], least: number[], room: number): number[] {
    const sum = natural.reduce((s, w) => s + w, 0);
    if (sum <= room) return natural.map(w => Math.floor(w + (room - sum) * w / sum));
    let low = 0, high = Math.max(...natural);
    for (let i = 0; i < 12; i++) {
        const cap = (low + high) / 2;
        if (natural.reduce((s, w, c) => s + Math.max(least[c], Math.min(w, cap)), 0) > room) high = cap; else low = cap;
    }
    return natural.map((w, c) => Math.floor(Math.max(least[c], Math.min(w, low))));
}

export const items: TabSetup = active => {
    const t = useItemsTab();
    const ctx = useContextMenu();
    const toast = useToast();
    const o = { active };
    /** Width of the table, told by the window. */
    const room = ref(1164);

    // A row only changes with the names; only rows that are shown or sorted are built.
    const cache = computed(() => { void t.deps.value; return new Map<unknown, ItemRow>(); });
    const rowAt = (rid: number): ItemRow | undefined => {
        const h = t.matched.value[rid];
        if (!h) return undefined;
        let row = cache.value.get(h);
        if (!row) cache.value.set(h, row = rowOf(h, rid, t.deps.value));
        row.rid = rid;
        return row;
    };
    /** Positions in `matched`, as the table and the CSV export order them. */
    const order = computed(() => (t.sortBy.value.length
        ? sortRows(t.matched.value.map((_, i) => rowAt(i)!), t.sortBy.value).map(r => r.rid)
        : t.matched.value.map((_, i) => i)));
    const paged = computed(() => paginate(order.value, t.pageSize.value, t.page.value));
    const rows = computed(() => paged.value.rows.map(i => rowAt(i)!));

    // --- filters ---
    const filters = [
        { model: t.entityFilter, names: t.entityNames, search: ref('') },
        { model: t.masterFilter, names: t.masterNames, search: ref('') },
        { model: t.storageFilter, names: t.storageNames, search: ref('') },
    ];
    const shownNames = filters.map(f => computed(() => {
        const q = f.search.value.trim().toLowerCase();
        return q ? f.names.value.filter(n => n.toLowerCase().includes(q)) : f.names.value;
    }));
    publish('items.filters', () => filters.map((f, i) => {
        const picked = new Set(f.model.value.map(String));
        const names = shownNames[i].value;
        return {
            label: [...picked].join('、'),
            options: names.slice(0, LIST_LIMIT).map(label => ({ label, marked: picked.has(label) })),
            more: Math.max(0, names.length - LIST_LIMIT),
        };
    }), o);

    /** The exclude chips, wrapped into lines here as the window cannot. */
    const excluded = computed(() => {
        let x = 50, y = 0;
        const place = (w: number) => {
            if (x + w > room.value && x > 0) { x = 0; y += 32; }
            const spot = { x, y, w };
            x += w + 8;
            return spot;
        };
        const chips = t.excludes.value.map(e => ({ text: e.value, ...place(Math.min(276, textWidth(e.value) + 58)) }));
        const clear = place(83);
        return { chips, clearX: clear.x, clearY: clear.y, height: clear.y + 28 };
    });

    publish('items.bar', () => {
        const p = paged.value;
        const none = !t.holders.value.length;
        return {
            query: t.query.value, queryError: t.queryError.value, loading: t.loading.value,
            count: `${t.entityCount.value} 個持有者／${t.itemKindCount.value} 種物品`,
            sheet: t.error.value ? 'error' : t.loading.value && none ? 'loading' : none ? 'empty' : '',
            error: t.error.value ?? '',
            excludes: t.excludes.value.length ? excluded.value : { chips: [], clearX: 0, clearY: 0, height: 0 },
            range: t.rangeTextOf(order.value.length, p.page),
            page: p.page, pageCount: p.pageCount, pages: p.pageCount > 1 ? pageItems(p.page, p.pageCount) : [],
            pageSize: t.pageSizeText.value,
            // The list goes back to its start when this changes.
            shows: [p.page, t.pageSize.value, order.value.length, ...t.sortBy.value.map(s => s.key + s.order)].join(),
        };
    }, o);

    publish('items.table', () => {
        const sort = t.sortBy.value;
        const least: number[] = [];
        const natural: number[] = [];
        const columns = t.columns.value.map(c => {
            const rank = sort.findIndex(s => s.key === c.key);
            const mark = rank < 0 ? '' : ` ${sort[rank].order === 'desc' ? '▼' : '▲'}${sort.length > 1 ? rank + 1 : ''}`;
            const ex = EXCLUDABLE.has(c.key);
            const head = textWidth(c.title + mark) + CELL_PAD;
            let widest = 0;
            for (const r of rows.value) widest = Math.max(widest, textWidth(String(r[c.key as keyof ItemRow] ?? '')));
            const all = Math.max(head, widest + CELL_PAD + (ex ? EX_WIDTH : 0));
            // A narrow window scrolls sideways rather than break names into four lines.
            const twoChars = CELL_PAD + (ex ? EX_WIDTH : 0) + 32;
            least.push(c.key === 'item' ? Math.min(all, ITEM_LEAST) : Math.max(head, Math.min(all, twoChars)));
            natural.push(all);
            return { key: c.key, title: c.title + mark, right: c.align === 'right', ex, width: 0, sorted: rank >= 0 };
        });
        const widths = fit(natural, least, room.value);
        columns.forEach((c, i) => { c.width = widths[i]; });
        return { columns, width: widths.reduce((s, w) => s + w, 0) };
    }, o);
    publish('items.rows', () => {
        const keys = t.columns.value.map(c => c.key as keyof ItemRow);
        return rows.value.map(r => ({
            rid: r.rid,
            cells: keys.map(k => String(r[k] ?? '')),
            tip: !!buildTip(t.matched.value[r.rid], t.deps.value),
        }));
    }, o);
    publish('items.columns', () => t.colItems.value, o);

    const hovered = ref(-1);
    publish('items.tip', () => {
        const h = t.matched.value[hovered.value];
        const tip = h && buildTip(h, t.deps.value);
        return tip ? tipLines(tip, rowAt(hovered.value)!.item) : [];
    }, { ...o, every: 0 });

    let exports = 0;
    type At = { key: string; x: number; y: number };
    onActions('items', {
        room: (w: number) => { room.value = w; },
        query: (s: string) => { t.query.value = s.slice(0, 300); },
        search: ([which, s]: string[]) => { filters[Number(which)].search.value = s; },
        pick: ([which, i]: number[]) => {
            const f = filters[which];
            const name = shownNames[which].value[i];
            if (name === undefined) return;
            const now = f.model.value.map(String);
            f.model.value = now.includes(name) ? now.filter(v => v !== name) : [...now, name];
        },
        unpick: (which: number) => { filters[which].model.value = []; },
        reload: () => t.reload(),
        column: (key: string) => t.toggleCol(key, !t.visibleCols.value.includes(key)),
        moveColumn: (r: { from: number; to: number }) => t.onColReorder(r.from, r.to),
        resetColumns: () => t.resetCols(),
        // The window process asks where to save and writes the file.
        export: () => __host.send('items.file', JSON.stringify({ n: ++exports, ...t.csvOf(order.value.map(i => rowAt(i)!)) })),
        saveFailed: () => toast.show('匯出失敗'),
        sort: ([key, shift]: string[]) => { t.sortBy.value = cycleSort(t.sortBy.value, key, !!shift); },
        exclude: ([col, rid]: string[]) => {
            const row = rowAt(Number(rid));
            if (row && (col === 'item' || col === 'entity' || col === 'storage')) t.addExclude(col, row[col]);
        },
        include: (i: number) => t.removeExclude(i),
        includeAll: () => { t.excludes.value = []; },
        chipMenu: (e: At) => t.chipMenu(at(e), Number(e.key)),
        menu: (e: At) => { const row = rowAt(Number(e.key)); if (row) t.rowMenu(row, at(e)); },
        hover: (rid: number) => { hovered.value = rid; },
        page: (n: number) => { t.page.value = Math.max(1, Math.min(n, paged.value.pageCount)); },
        pageSize: (s: string) => { if (s.trim()) t.pageSizeText.value = s.trim(); },
        sizeMenu: (e: At) => ctx.open(at(e), t.pageSizeItems.map(i => ({ label: i.title, action: () => { t.pageSizeText.value = i.value; } }))),
    });
};
