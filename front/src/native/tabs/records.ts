import { computed } from 'vue';
import { dungeonDisplayName, splitOwnerArcana, type BattlePlayer, type BattleRow, type RewardItem } from '@/lib/battleFilter';
import { BATTLE_COL_LABELS, musicTitle, partyShare, sortedPlayers } from '@/lib/battleRecordsView';
import { arcanaTitle } from '@/lib/arcana';
import { rewardItemName } from '@/lib/itemName';
import { rareDropsOf } from '@/lib/rareDrops';
import { recordsItemFilter } from '@/lib/recordsItemFilter';
import { formatDuration, humanReadableNumber } from '@/lib/util';
import { dateView, dpsTitle, isBest, pageItems, partyRewards, startTime, typedDate } from '@/desktop/tabs/records/recordCells';
import { useRecordsTab } from '@/desktop/tabs/records/useRecordsTab';
import { enchantNameMap, itemNameMap } from '@/store';
import { at } from '../menus';
import { onActions, publish } from '../view';
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import type { TabSetup } from './index';

// A cheque's count is its amount, not a stack size.
const icon = (it: RewardItem) => {
    const tip = rewardItemName(it.ItemClass, it.Enchant);
    return { id: it.ItemClass, count: it.ItemClass !== 2004 && it.Count > 1 ? `${it.Count}` : '', tip, initial: [...tip][0] };
};
const arcana = (p: BattlePlayer) => ({ id: p.Arcana, tip: `${arcanaTitle(p.Arcana)}：${p.Name}` });
const num = (v?: number) => (v ? humanReadableNumber(v) : '-');

/** Text width in the list's font, enough to size a column without asking the window. */
const textWidth = (s: string) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e7f ? 15 : 8.2), 0);
// The cells inset their text by 8 and 10; less than that cuts the widest one.
const CELL_PAD = 19;
/** A longer name in these columns ends in …, as in the web table. */
const CLIPPED: Record<string, number> = { dungeon: 162, bossName: 135, player: 120 };

export const records: TabSetup = active => {
    const t = useRecordsTab();
    const ctx = useContextMenu();
    const o = { active };

    const cellsOf = (row: BattleRow) => {
        const time = startTime(row);
        const split = splitOwnerArcana(row.players ?? [], row.player);
        const own = split.owner || split.teammates.length;
        const stat = t.stats.value.get(`${row.player}|${row.bossRace}`);
        return {
            key: row.key, file: row.file, time: time.short, timeTip: time.full,
            dungeon: dungeonDisplayName(row.code), boss: row.bossName || '-',
            duration: row.durationSec ? formatDuration(row.durationSec) : '-',
            cleared: row.cleared === true ? 'yes' : row.cleared === false ? 'no' : '',
            player: row.player, dps: num(row.ownerDps), dpsTip: dpsTitle(row, stat), best: isBest(row, stat),
            activeDps: num(row.ownerActiveDps), party: row.partySize ? `${row.partySize}` : '-',
            arcana: own ? [...(split.owner ? [split.owner] : []), ...split.teammates].map(arcana)
                : row.ownerArcana ? [{ id: row.ownerArcana, tip: arcanaTitle(row.ownerArcana) }] : [],
            sep: !!split.owner && split.teammates.length > 0,
            music: row.musicCcId && row.musicPct ? row.musicCcId : 0,
            musicTip: row.musicCcId ? musicTitle(row.musicCcId) : '',
            musicPct: row.musicCcId && row.musicPct ? `${row.musicPct.toFixed(1)}%` : '',
            chest: (row.rewards?.PartyChest?.Items ?? []).map(icon),
            rare: rareDropsOf(row).map(icon),
            client: row.client || '-',
        };
    };
    // Cells never change while the list of records and the names stay the same.
    const cache = computed(() => {
        void [t.battles.value, itemNameMap.value, enchantNameMap.value];
        return new Map<string, ReturnType<typeof cellsOf>>();
    });
    const cells = computed(() => t.paged.value.rows.map(row => {
        let c = cache.value.get(row.key);
        if (!c) cache.value.set(row.key, c = cellsOf(row));
        return c;
    }));

    const widthOf: Record<string, (c: ReturnType<typeof cellsOf>) => number> = {
        startedAt: c => textWidth(c.time), dungeon: c => textWidth(c.dungeon), bossName: c => textWidth(c.boss),
        duration: c => textWidth(c.duration), cleared: () => 16, player: c => textWidth(c.player),
        dps: c => textWidth(c.dps) + (c.best ? 17 : 0), activeDps: c => textWidth(c.activeDps), partySize: c => textWidth(c.party),
        arcana: c => c.arcana.length * 25 + (c.sep ? 10 : 0), music: c => (c.music ? 27 + textWidth(c.musicPct) : 0),
        partyChest: c => c.chest.length * 31, rareDrop: c => c.rare.length * 31, client: c => textWidth(c.client),
    };
    publish('records.head', () => {
        const sort = t.sortBy.value[0];
        const columns = t.columns.value.filter(c => c.key !== 'actions').map(c => {
            const sorted = c.key === sort.key;
            const title = c.title + (!sorted ? '' : sort.order === 'desc' ? ' ▼' : ' ▲');
            let pref = textWidth(title);
            for (const row of cells.value) pref = Math.max(pref, widthOf[c.key](row));
            const width = Math.min(pref, CLIPPED[c.key] ?? pref) + CELL_PAD;
            return { key: c.key, title, sortable: !!('sortable' in c && c.sortable), sorted, right: 'align' in c && c.align === 'right', width };
        });
        return { columns, min: columns.reduce((s, c) => s + c.width, 0) };
    }, o);

    const detailOf = (row: BattleRow) => {
        const r = partyRewards(row);
        const draft = t.noteDraft.value[row.file];
        const saved = row.note ?? '';
        return {
            key: row.key, file: row.file, gear: !!row.gearAt,
            players: sortedPlayers(row).map(p => ({
                name: p.Name, arcana: p.Arcana, arcanaTip: p.Arcana ? arcanaTitle(p.Arcana) : '',
                damage: humanReadableNumber(p.Damage), dps: humanReadableNumber(p.Dps), active: num(p.ActiveDps), share: partyShare(row, p),
            })),
            noParty: !row.players?.length && !row.rewards,
            rewards: !!row.rewards,
            party: (r.party?.Items ?? []).map(it => ({ ...icon(it), winner: it.Winner })),
            chestTitle: r.byChest ? `個人寶箱 · ${r.chests.length} 個` : `個人寶箱 · ${r.chests.length} / ${r.total} 人開了`,
            lines: r.byChest
                ? r.chests.map(c => ({ who: c.OwnerName || c.Owner, opened: true, items: c.Items.map(icon) }))
                : r.roster.map(p => ({ who: p.Name, opened: !!r.chestOf(p.EntityId), items: (r.chestOf(p.EntityId)?.Items ?? []).map(icon) })),
            note: draft ?? saved, dirty: (draft ?? saved) !== saved,
        };
    };
    const open = computed(() => t.paged.value.rows.filter(r => t.expanded.value.includes(r.key)));
    publish('records.details', () => open.value.map(detailOf), o);
    publish('records.rows', () => {
        const index = new Map(open.value.map((r, i) => [r.key, i]));
        return cells.value.map(c => ({ ...c, detail: index.get(c.key) ?? -1 }));
    }, o);
    publish('records.state', () => ({ armed: t.armedKey.value, loading: t.loadingFile.value }), { ...o, every: 0 });

    const selects = computed(() => [
        { model: t.codeFilter, items: t.codeItems.value },
        { model: t.bossFilter, items: t.bossItems.value },
        { model: t.playerFilter, items: t.playerItems.value },
        { model: t.clearedFilter, items: t.CLEARED_ITEMS },
        { model: t.clientFromFilter, items: t.clientItems.value },
        { model: t.clientToFilter, items: t.clientItems.value },
    ]);
    publish('records.options', () => selects.value.map(s => ({ items: s.items.map(i => i.title) })), o);
    publish('records.bar', () => {
        const p = t.paged.value;
        const none = !t.battles.value.length;
        return {
            picked: selects.value.map(s => s.items.findIndex(i => i.value === s.model.value)),
            from: dateView(t.fromInput.value, '00:00'), to: dateView(t.toInput.value, '23:59'),
            pageSize: t.pageSizeText.value,
            stats: t.loading.value && none ? '讀取中…' : `${t.rows.value.length} 場・${t.fileCount.value} 個檔案・${t.sizeText.value}`,
            chip: recordsItemFilter.value ? `只看開到 ${t.itemChipName.value} 的場次` : '',
            loading: t.loading.value,
            // The list goes back to its start when this changes.
            shows: [p.page, t.rows.value.length, t.sort.value.key, t.sort.value.dir, recordsItemFilter.value?.itemClass].join(),
            sheet: t.error.value ? 'error' : none ? (t.loading.value ? 'loading' : 'empty') : !t.rows.value.length ? 'none' : '',
            error: t.error.value ?? '',
            page: p.page, pages: p.pageCount > 1 ? pageItems(p.page, p.pageCount) : [], pageCount: p.pageCount,
            columns: t.colItems.value.map(c => ({ key: c.key, label: BATTLE_COL_LABELS[c.key], on: c.checked })),
        };
    }, o);

    const row = (key: string) => t.rows.value.find(r => r.key === key);
    const dates = { from: [t.fromInput, '00:00'], to: [t.toInput, '23:59'] } as const;
    type At = { key: string; x: number; y: number };
    onActions('records', {
        pick: ([which, i]: number[]) => { const s = selects.value[which]; s.model.value = s.items[i]?.value ?? ''; },
        // Text that is no date is dropped, as the browser's date box does.
        date: ([which, text]: ['from' | 'to', string]) => {
            const [model, clock] = dates[which];
            const v = typedDate(text, clock);
            if (v !== null) model.value = v;
        },
        pageSize: (text: string) => { if (text.trim()) t.pageSizeText.value = text.trim(); },
        sizeMenu: (e: At) => ctx.open(at(e), t.pageSizeItems.map(i => ({ label: i.title, action: () => { t.pageSizeText.value = i.value; } }))),
        page: (n: number) => { t.page.value = Math.max(1, Math.min(n, t.paged.value.pageCount)); },
        reload: () => t.reload(),
        column: (key: string) => t.onColToggle(key),
        moveColumn: (r: { from: number; to: number }) => t.onColReorder(r.from, r.to),
        unchip: () => { recordsItemFilter.value = null; },
        sort: (key: string) => {
            const cur = t.sortBy.value[0];
            t.onSortBy([{ key, order: cur.key === key && cur.order === 'desc' ? 'asc' : 'desc' }]);
        },
        menu: (e: At) => { const r = row(e.key); if (r) t.rowMenu(r, at(e)); },
        expand: (key: string) => t.toggleExpand(key),
        copyGear: (key: string) => { const r = row(key); if (r) void t.copyGear(r); },
        openGear: (key: string) => { const r = row(key); if (r) void t.openGear(r); },
        reveal: (file: string) => t.revealRecord(file),
        load: (file: string) => t.loadRecord(file),
        remove: (file: string) => t.onDeleteClick(file),
        draft: ([file, text]: string[]) => { t.noteDraft.value[file] = text; },
        save: (file: string) => {
            const r = t.rows.value.find(x => x.file === file);
            if (r) void t.saveNote(file, t.noteDraft.value[file] ?? r.note ?? '');
        },
    });
};
