// State and actions of the 角色 tab, shared by the Vue tab and the native UI.
import { computed, ref } from 'vue';
import { actorManager, itemNameMap, raceNameMap } from '@/store';
import { listPcEntities, stripId } from '@/lib/entityView';
import { COLOR_KEYS, colorCode, sortByCharSlot } from '@/lib/charSlots';
import { buildStyle, encodeB64Url, noginogiUrl, prilusUrl } from '@/lib/charSimul';
import { openExternal } from '@/lib/openExternal';
import type { EntityActor, EntityItem } from '@/eventActor';
import { useContextMenu } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';

export function useCharacters() {
    const ctx = useContextMenu();
    const toast = useToast();

    const pcs = computed(() => listPcEntities(actorManager.value.entityMap));
    // Several rows can be open at once; keyed by entity id.
    const open = ref(new Set<string>());

    function toggle(id: string) {
        const s = new Set(open.value);
        if (!s.delete(id)) s.add(id);
        open.value = s;
    }

    const raceOf = (p: EntityActor) => stripId(raceNameMap.value[p.raceId], `${p.raceId}`);
    const itemLabel = (it: EntityItem) => stripId(itemNameMap.value[it.ItemId], `Item ${it.ItemId}`);
    const equipOf = (p: EntityActor) => sortByCharSlot(Object.values(p.equipItemMap));
    const query = ref('');
    const needle = computed(() => query.value.trim().toLowerCase());
    const filtering = computed(() => needle.value !== '');
    const shown = computed(() => {
        const n = needle.value;
        if (!n) return pcs.value;
        const hit = (s: string | undefined) => (s ?? '').toLowerCase().includes(n);
        return pcs.value.filter(p =>
            hit(p.name) || hit(p.guildName) || hit(raceOf(p)) || Object.values(p.equipItemMap).some(it => hit(itemLabel(it))));
    });
    // Chips: display code, plus the raw value for the title.
    const chipsOf = (it: EntityItem) => {
        const rec = it as unknown as Record<string, string>;
        return COLOR_KEYS.filter(k => rec[k] !== undefined).map(k => ({ key: k, raw: rec[k], code: colorCode(rec[k]) }));
    };

    async function copy(text: string, done = '已複製') {
        try {
            await navigator.clipboard.writeText(text);
            toast.show(done);
        } catch {
            toast.show('複製失敗');
        }
    }

    function personMenu(e: MouseEvent, p: EntityActor) {
        ctx.open(e, [
            { label: '複製角色名', action: () => copy(p.name) },
            { label: '複製公會', disabled: !p.guildName, action: () => copy(p.guildName) },
            { label: '複製種族', action: () => copy(raceOf(p)) },
        ]);
    }
    function itemMenu(e: MouseEvent, it: EntityItem) {
        ctx.open(e, [
            { label: '複製物品名', action: () => copy(itemLabel(it)) },
            { label: '複製物品 ID', action: () => copy(String(it.ItemId)) },
        ]);
    }
    function simulMenu(e: MouseEvent, p: EntityActor) {
        const style = buildStyle(p);
        ctx.open(e, [
            { label: '複製模擬代碼', action: () => copy(encodeB64Url({ name: p.name, style }), '已複製模擬代碼') },
            { label: '在 Prilus 開啟', action: () => openExternal(prilusUrl(style)) },
            { label: '在 noginogi 開啟', action: () => openExternal(noginogiUrl(p.name, style)) },
        ]);
    }

    return {
        pcs, open, toggle, query, filtering, shown, raceOf, itemLabel, equipOf, chipsOf,
        copy, personMenu, itemMenu, simulMenu,
    };
}
