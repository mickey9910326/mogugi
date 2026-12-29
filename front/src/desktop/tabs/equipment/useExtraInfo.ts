// useExtraInfo.ts — star chart, cards, traits, pets and dolls, and which of them are open.
import { computed, ref } from 'vue';
import type { ownerAstrology, ownerDolls, ownerPet, ownerReads } from '@/protocols';
import { itemNameMap, raceNameMap, skillNameMap } from '@/store';
import { cardGroups, chartRows, deckInfo, dollRows, petRows, traitRows, type ExtraTables } from '@/lib/extraInfo';
import { UNREADABLE } from '@/lib/gearReads';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

export interface ExtraInfoProps {
    astrology: ownerAstrology | null;
    skillRanks: Record<string, number> | null;
    pets: ownerPet[] | null;
    dolls: ownerDolls | null;
    reads: ownerReads | null;
    tables: ExtraTables;
}

export function useExtraInfo(props: ExtraInfoProps) {
    const unread = (part: 'charts' | 'cards' | 'pets' | 'dolls') => props.reads?.[part]?.failed ? UNREADABLE : '還沒讀到';

    const charts = computed(() => props.astrology?.charts ?? null);
    const active = computed(() => props.astrology?.active ?? null);
    const picked = ref<number | null>(null);
    const shown = computed({
        get: () => picked.value ?? active.value ?? Math.max(0, charts.value?.findIndex(c => c) ?? 0),
        set: i => { picked.value = i; },
    });
    const chartTabs = computed(() => (charts.value ?? []).map((_, i) => ({ value: i, label: `第 ${i + 1} 組${i === active.value ? '（使用中）' : ''}` })));
    const chart = computed(() => {
        const slots = charts.value?.[shown.value];
        return slots ? chartRows(slots, props.tables, skillNameMap.value) : [];
    });
    const deck = computed(() => props.astrology?.deck && deckInfo(props.astrology.deck, props.astrology.cardLevels, props.tables));
    const deckEmpty = computed(() => !props.astrology?.deck?.some(c => c));
    const rest = computed(() => props.astrology?.cardLevels && cardGroups(props.astrology.deck, props.astrology.cardLevels, props.tables));

    const traits = computed(() => props.skillRanks && traitRows(props.skillRanks, skillNameMap.value, props.tables));
    const PET_HEADS = [{ label: '名稱' }, { label: '目前', width: '3em' }, { label: '累積', width: '4.5em' }];
    const pets = computed(() => petRows(props.pets ?? [], raceNameMap.value).map(p => [p.name, p.level ?? '—', p.total ?? '—']));
    const DOLL_HEADS = [{ label: '名稱' }, { label: '狀態', width: '4.5em' }];
    const dolls = computed(() => props.dolls && dollRows(props.dolls, itemNameMap.value).map(d => [d.name, d.out ? '召喚中' : '']));

    const chartSummary = computed(() => {
        if (!charts.value) return unread('charts');
        if (!charts.value.some(c => c)) return '沒有星盤';
        return active.value === null ? '' : `使用中：第 ${active.value + 1} 組`;
    });
    const parts = computed(() => [
        { id: 'astrology', title: '星盤與卡牌', summary: chartSummary.value, has: !!props.astrology },
        { id: 'traits', title: '戰鬥特性', summary: !traits.value ? '還沒讀到' : traits.value.length ? `${traits.value.length} 項` : '沒有', has: !!traits.value?.length },
        { id: 'pets', title: '寵物', summary: !props.pets ? unread('pets') : props.pets.length ? `帳號共 ${props.pets.length} 隻` : '沒有寵物', has: !!props.pets?.length },
        { id: 'dolls', title: '娃娃包', summary: !dolls.value ? unread('dolls') : dolls.value.length ? `${dolls.value.length} 個` : '沒有娃娃包', has: !!dolls.value?.length },
    ]);

    // Shared with the lists of the detail, by id.
    const KEY = 'equipmentOpenLists';
    const stored = () => loadSetting<string[]>(KEY, [], (v): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string'));
    const open = ref(new Set(stored()));
    function toggle(id: string) {
        const on = !open.value.has(id);
        open.value = new Set([...open.value].filter(x => x !== id).concat(on ? id : []));
        saveSetting(KEY, [...stored().filter(x => x !== id), ...(on ? [id] : [])]);
    }

    return { unread, charts, shown, chartTabs, chart, deck, deckEmpty, rest, traits, PET_HEADS, pets, DOLL_HEADS, dolls, chartSummary, parts, open, toggle };
}
