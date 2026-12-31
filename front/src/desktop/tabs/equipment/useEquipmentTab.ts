// useEquipmentTab.ts — state of the equipment tab, shared by both UIs.
import { computed, ref, shallowRef, watch } from 'vue';
import {
    db, enchantInfoMap, enchantNameMap, itemNameMap, itemUpgradeMap, manualFormMap, metalwareMap, skillNameMap,
    ownerAstrology, ownerCharacterName, ownerComboCard, ownerConditions, ownerDolls, ownerEquipment, ownerExtraSets, ownerFarm, ownerMagicCircles, ownerPets, ownerProfile, ownerReads, ownerStats, ownerTotems,
} from '@/store';
import { buildTip, displayName, isRelicPocket } from '@/lib/itemTooltip';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { asHolder, makeTooltipDeps } from '@/lib/tooltipDeps';
import { WEAPON_POCKETS, buildBoard, entryByPocket, tipText, type BoardCell } from '@/lib/equipBoard';
import {
    OTHER_SOURCES, blankModel, gearModel, loadGearTables, type GearRow, type GearTables,
} from '@/lib/gearModel';
import { gearStardust } from '@/lib/gearCode';
import { readItems } from '@/lib/gearReads';
import { NO_EXTRA, loadExtraTables } from '@/lib/extraInfo';
import { circleInfo } from '@/lib/magicCircles';
import { ARCANA_BY_SKILL } from '@/lib/arcanaTable';
import { TABLES, buildGearData } from '@/vendor/gear/data.js';
import type { GroupId } from '@/vendor/gear/total.js';
import { useContextMenu, type MenuItem } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';
import type { ArcanaSkill } from './useSourceDetail';

/** active: false while the tab is hidden and should not follow the character. */
export function useEquipmentTab(active: () => boolean = () => true) {
    const ctx = useContextMenu();
    const toast = useToast();

    const live = computed(() => ({
        equipment: ownerEquipment.value,
        totems: ownerTotems.value,
        magicCircles: ownerMagicCircles.value,
        comboCard: ownerComboCard.value,
        extraSets: ownerExtraSets.value,
        astrology: ownerAstrology.value,
        pets: ownerPets.value,
        dolls: ownerDolls.value,
        reads: ownerReads.value,
        panel: ownerStats.value,
        profile: ownerProfile.value,
        farm: ownerFarm.value,
        name: ownerCharacterName.value,
    }));
    // With auto-update off the page freezes on the last refresh.
    const autoFetch = ref(loadSetting('equipmentAutoFetch', true, (v): v is boolean => typeof v === 'boolean'));
    const frozen = shallowRef<typeof live.value>({
        equipment: [], totems: null, magicCircles: null, comboCard: null, extraSets: null, astrology: null, pets: null, dolls: null, reads: null, panel: null, profile: null, farm: null, name: '',
    });
    // Conditions change far more often, so they are kept apart from the rest: only the model and the code read them.
    const frozenConditions = shallowRef<typeof ownerConditions.value>(null);
    function refresh() {
        frozen.value = live.value;
        frozenConditions.value = ownerConditions.value;
    }
    // A hidden tab keeps the values it had, so nothing is worked out for it.
    const data = computed((old?: typeof live.value): typeof live.value => old && !active() ? old : autoFetch.value ? live.value : frozen.value);
    const conditions = computed((old?: typeof ownerConditions.value): typeof ownerConditions.value =>
        old !== undefined && !active() ? old : autoFetch.value ? ownerConditions.value : frozenConditions.value);
    const gearInput = computed(() => ({ ...data.value, conditions: conditions.value }));
    watch(autoFetch, (on, wasOn) => {
        if (wasOn && !on) refresh();
        saveSetting('equipmentAutoFetch', on);
    });

    // Relic pockets (32-35) keep their effect text in the item description only.
    const itemDescMap = ref<Record<number, string>>({});
    watch(() => data.value.equipment, async items => {
        try {
            const ids = [...new Set(items.filter(e => isRelicPocket(e.pocket)).map(e => e.item.id))];
            itemDescMap.value = ids.length ? await db.value.getItemDescriptions(ids) : {};
        } catch (e) {
            console.warn('equipment: relic description fetch failed', e);
        }
    }, { immediate: true });

    const deps = computed(() => makeTooltipDeps({
        itemNameMap: itemNameMap.value,
        enchantNameMap: enchantNameMap.value,
        enchantInfoMap: enchantInfoMap.value,
        metalwareMap: metalwareMap.value,
        manualFormMap: manualFormMap.value,
        itemUpgradeMap: itemUpgradeMap.value,
        itemDescMap: itemDescMap.value,
    }));
    const entries = computed(() => entryByPocket(data.value.equipment, deps.value));
    const totems = computed(() => (data.value.totems ?? []).map(({ eid, item }) => {
        const holder = asHolder(item);
        return { eid, item, name: displayName(holder, deps.value), tip: buildTip(holder, deps.value) };
    }));

    // Loaded once per database; until then the stats are blank.
    const tables = shallowRef<GearTables | null>(null);
    const extraTables = shallowRef(NO_EXTRA);
    function load() {
        loadExtraTables(db.value).then(loaded => { extraTables.value = loaded; });
        loadGearTables(db.value).then(loaded => { tables.value = loaded; });
    }
    load();
    // Opening the tab again is the chance to read what failed.
    const retry = () => { if (tables.value?.failed.length) load(); };
    const NO_TABLES = { data: buildGearData({}) };
    const warning = computed(() => {
        const failed = tables.value?.failed;
        if (!failed?.length) return '';
        // All of them failing means there is no game data, and the names would tell a player nothing.
        return failed.length === TABLES.length ? '缺少計算素質用的遊戲資料，素質會少算很多，請把 gamedata 資料夾一起更新'
            : `遊戲資料不完整，素質會少算：${failed.join('、')}`;
    });

    const reads = computed(() => readItems(gearInput.value));
    const lacking = computed(() => reads.value.flatMap(i => i.lacking));

    // Picks both hands for the board, the table and the stats: the set in use, or what the player picked for this character. Not remembered.
    const pickedSet = ref<{ name: string; set: 0 | 1 } | null>(null);
    const weaponSet = computed<0 | 1>({
        get: () => (pickedSet.value?.name === data.value.name ? pickedSet.value.set : data.value.panel?.weaponSet ?? 0),
        set: set => { pickedSet.value = { name: data.value.name, set }; },
    });
    const cells = computed(() => buildBoard(data.value.equipment, weaponSet.value, deps.value, entries.value));
    const runes = computed(() => data.value.profile?.ogham ?? null);
    const worn = computed(() => !!data.value.profile || !!data.value.equipment.length);
    // The time only tells whether the artisan bonus of a weapon is over, so it is read again with the next change.
    const model = computed(() => {
        const input = { ...gearInput.value, version: __APP_VERSION__, now: new Date() };
        const out = gearModel(input, tables.value ?? NO_TABLES, weaponSet.value);
        return tables.value ? out : blankModel(out);
    });
    // Worn items and totems go by the names the board shows.
    const groups = computed(() => model.value.groups.map(g => ({ ...g, rows: g.rows.map(named) })));
    const tableGroups = computed(() => model.value.capGroups.map(g => ({ ...g, rows: g.rows.map(named) })));
    // The board shows the single items where the table has only what they add up to.
    const sources = computed(() => {
        const { lists } = model.value;
        return [...lists, ...groups.value.filter(g => !lists.some(l => l.id === g.id))];
    });
    function named(row: GearRow): GearRow {
        let name: string | undefined;
        if (row.key.startsWith('totem:')) name = totems.value.find(t => row.key === `totem:${t.eid}`)?.name;
        else if (row.key === `p:${row.pocket}`) name = entries.value.get(row.pocket!)?.name;
        return name === undefined ? row : { ...row, name };
    }
    const classId = computed(() => data.value.profile?.multiClass?.currentClassId ?? 0);

    const stardust = computed(() => gearStardust(data.value.profile?.stardust, data.value.equipment));
    const circles = computed(() => circleInfo(data.value.magicCircles, classId.value, (tables.value ?? NO_TABLES).data));

    /** Null when the arcana or the ranks were not read. */
    const skills = computed((): ArcanaSkill[] | null => {
        const { multiClass, skillRanks } = data.value.profile ?? {};
        if (!multiClass || !skillRanks) return null;
        return Object.entries(skillRanks)
            .filter(([id]) => ARCANA_BY_SKILL[Number(id)] === multiClass.currentClassId)
            .map(([id, rank]) => ({ id, rank, name: skillNameMap.value[Number(id)] ?? `#${id}` }));
    });

    const rows = computed(() => groups.value.flatMap(g => g.rows));
    const picked = ref<string | null>(null);
    const selectable = (id: string) => id === 'farm' || id === 'totem' || id === 'circles'
        || (OTHER_SOURCES.includes(id as GroupId) && sources.value.some(g => g.id === id))
        || (/^(p:\d+$|ogham:)/.test(id) && rows.value.some(r => r.key === id));
    const selected = computed(() => picked.value && selectable(picked.value)
        ? picked.value : `p:${WEAPON_POCKETS.wl[weaponSet.value]}`);
    // A source that disappeared must not take the selection back when it returns.
    watch(selected, id => { if (id !== picked.value) picked.value = null; });
    const selectedRow = computed(() => rows.value.find(r => r.key === selected.value));
    const selectedGroup = computed(() => {
        const g = model.value.detailGroups.find(x => x.id === selected.value);
        return g && { ...g, rows: g.rows.map(named) };
    });
    const selectedTip = computed(() => {
        const [kind, key] = selected.value.split(':');
        if (kind === 'p') return entries.value.get(Number(key))?.tip ?? null;
        return null;
    });
    const totemTips = computed(() => Object.fromEntries(totems.value.map(t => [`totem:${t.eid}`, t.tip])));
    const totemsRead = computed(() => !!data.value.profile && !!data.value.totems);

    // By title, for this run only.
    const folded = ref(new Set<string>());

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.show('已複製');
        } catch {
            toast.show('複製失敗');
        }
    }

    function slotMenu(e: MouseEvent, c: BoardCell) {
        const en = c.entry;
        const items: MenuItem[] = [
            { label: '複製物品名', disabled: !en, action: () => copy(en!.name) },
            { label: '複製物品 ID', disabled: !en, action: () => copy(String(en!.item.id)) },
            { label: '複製提示文字', disabled: !en, action: () => copy(tipText(en!.name, en!.tip)) },
        ];
        if (c.weapon) {
            items.push({ label: '切換 I／II', disabled: false, action: () => { weaponSet.value = c.set ? 0 : 1; } });
        }
        ctx.open(e, items);
    }
    function rowMenu(e: MouseEvent, row: GearRow) {
        // Titles, runes and the like have a name too, but it is not an item's.
        if (row.name && row.itemId !== undefined) ctx.open(e, [{ label: '複製物品名', action: () => copy(row.name!) }]);
    }

    return {
        autoFetch, refresh, data, gearInput, totems, tables, extraTables, retry, warning, reads, lacking, weaponSet, cells, runes, worn, model, groups, tableGroups, sources, classId, stardust, circles, skills, picked, selected, selectedRow, selectedGroup, selectedTip, totemTips, totemsRead, entries, folded, copy, slotMenu, rowMenu,
    };
}
