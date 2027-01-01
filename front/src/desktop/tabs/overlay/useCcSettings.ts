import { computed, ref } from 'vue';
import { condNameMap, skillNameMap } from '@/store';
import { ccName } from '@/lib/util';
import { COMPONENT_NAMES } from '@/lib/overlayComponents';
import {
    BALL_ITEM, BALL_MAX_SEC, defaultCcItem, defaultCcSection, itemKey, MUSIC_CC, type CcItem, type CcLook, type CcSection, type CcSectionId,
} from '@/lib/overlaySections';
import { itemName } from '@/overlay/sectionView';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import type { PickerItem, PickerMark } from './pickerItems';
import { useFrameBlocks, useSectionLayout } from './sectionLayout';

export const LABEL_MAX = 6;

/** The item list and the shared picker of one CC section page. */
export function useCcSettings(section: () => CcSectionId) {
    const sec = computed(() => overlaySettings.value[section()]);
    const look = computed(() => sec.value.look);
    const setSec = (mut: (s: CcSection) => void) => updateOverlaySettings(s => mut(s[section()]));
    const setItem = (id: number, mut: (it: CcItem) => void) => setSec(s => {
        const it = s.items.find(i => i.id === id);
        if (it) mut(it);
    });

    const { forget } = useSectionLayout(section);
    const frameBlocks = useFrameBlocks(
        section, () => look.value,
        l => setSec(s => { s.look = l as CcLook; }),
        () => setSec(s => { s.look = defaultCcSection(section()).look; }),
    );
    const itemsOf = (keys: string[]) => keys.map(k => sec.value.items.find(i => itemKey(i) === k)).filter((i): i is CcItem => !!i);
    const openId = ref<number | null>(null);

    const cc = (id: number) => ccName(condNameMap.value, id);
    const labelOf = (id: number) => Array.from(cc(id)).slice(0, LABEL_MAX).join('');
    const nameOf = (it: CcItem) => itemName(section(), itemKey(it), it);
    const isMusic = (it: CcItem) => it.ids.some(id => MUSIC_CC.includes(id));

    function add(id: number) {
        setSec(s => { if (!s.items.some(i => i.id === id)) s.items.push(defaultCcItem(section(), id, labelOf(id))); });
        openId.value = id;
    }
    const reset = (id: number) => setSec(s => {
        const i = s.items.findIndex(x => x.id === id);
        if (i >= 0) s.items[i] = defaultCcItem(section(), id, labelOf(id));
    });
    function remove(it: CcItem) {
        setSec(s => { s.items = s.items.filter(x => x.id !== it.id); });
        forget(itemKey(it));
        if (openId.value === it.id) openId.value = null;
    }
    const setLabel = (id: number, text: string) => {
        const v = Array.from(text).slice(0, LABEL_MAX).join('');
        setItem(id, it => { it.label = v; });
    };
    function setWarnSec(id: number, raw: string) {
        const n = Math.round(Number(raw));
        if (Number.isFinite(n) && n >= 1) setItem(id, it => { it.warnSec = Math.min(id === BALL_ITEM ? BALL_MAX_SEC : 600, n); });
    }

    // The shared picker: a new item, an item's icon, a watched CC, the 不提醒條件 CC.
    type PickCtx = { mode: 'add' } | { mode: 'icon' | 'alt' | 'renew'; id: number };
    const pickCtx = ref<PickCtx | null>(null);
    const iconSrc = ref<'cc' | 'skill'>('cc');
    const ccItems = computed((): PickerItem[] => Object.keys(condNameMap.value).map(Number)
        .sort((a, b) => a - b).map(id => ({ id, name: cc(id) })));
    const skillItems = computed((): PickerItem[] => Object.entries(skillNameMap.value)
        .map(([id, name]) => ({ id: Number(id), name })).sort((a, b) => a.id - b.id));
    function openPicker(ctx: PickCtx) {
        if (ctx.mode === 'icon') iconSrc.value = sec.value.items.find(i => i.id === ctx.id)?.icon.kind ?? 'cc';
        pickCtx.value = ctx;
    }
    const picker = computed(() => {
        const c = pickCtx.value;
        if (!c) return null;
        if (c.mode === 'add') {
            return {
                title: `新增 CC（${COMPONENT_NAMES[section()]}）`, items: ccItems.value, iconKind: 'cc' as const,
                markOf: (id: number): PickerMark => sec.value.items.some(i => i.id === id) ? 'added' : '',
            };
        }
        const it = sec.value.items.find(i => i.id === c.id);
        if (!it) return null;
        if (c.mode === 'icon') {
            const src = iconSrc.value;
            return {
                title: `選擇圖示（${nameOf(it)}）`, items: src === 'cc' ? ccItems.value : skillItems.value,
                iconKind: src,
                markOf: (id: number): PickerMark => it.icon.kind === src && it.icon.id === id ? 'cur' : '',
                sources: [{ value: 'cc', label: 'CC' }, { value: 'skill', label: '技能' }],
            };
        }
        return {
            title: c.mode === 'alt' ? `監測 CC（${nameOf(it)}）` : `不提醒條件（${nameOf(it)}）`, items: ccItems.value, iconKind: 'cc' as const,
            markOf: (id: number): PickerMark => c.mode === 'alt' ? (it.ids.includes(id) ? 'added' : '') : (it.renew === id ? 'cur' : ''),
        };
    });
    function onPick(id: number) {
        const c = pickCtx.value;
        pickCtx.value = null;
        if (!c) return;
        if (c.mode === 'add') add(id);
        else if (c.mode === 'icon') setItem(c.id, it => { it.icon = { kind: iconSrc.value, id }; });
        else if (c.mode === 'alt') setItem(c.id, it => { if (!it.ids.includes(id)) it.ids.push(id); });
        else setItem(c.id, it => { it.renew = id; });
    }
    return {
        ...frameBlocks, sec, itemsOf, openId, cc, nameOf, isMusic, setItem, reset, remove, setLabel, setWarnSec,
        pickCtx, iconSrc, picker, openPicker, onPick,
    };
}
