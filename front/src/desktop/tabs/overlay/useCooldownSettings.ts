import { computed, ref } from 'vue';
import { playerSkillIds, skillNameMap } from '@/store';
import { ARCANA_BY_SKILL, ARCANA_NAMES } from '@/lib/arcanaTable';
import {
    defaultCooldownItem, defaultCooldownSection, itemKey, roundTenth,
    type CooldownItem, type CooldownLook, type CooldownSection, type CooldownWho,
} from '@/lib/overlaySections';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import type { PickerItem, PickerMark } from './pickerItems';
import { useFrameBlocks, useSectionLayout } from './sectionLayout';

export const WHO: { value: CooldownWho; label: string }[] = [
    { value: 'self', label: '自身' }, { value: 'party', label: '隊伍' }, { value: 'all', label: '全部' },
];
export const FILTERS = [{ value: 'all', label: '全部' }, { value: 'arcana', label: '秘法技能' }];
const ARCANA_SKILLS = { lo: 59000, hi: 59199 };

/** The skill list and the skill picker of the cooldown page. */
export function useCooldownSettings() {
    const sec = computed(() => overlaySettings.value.cooldown);
    const look = computed(() => sec.value.look);
    const setSec = (mut: (s: CooldownSection) => void) => updateOverlaySettings(s => mut(s.cooldown));
    const setItem = (id: number, mut: (it: CooldownItem) => void) => setSec(s => {
        const it = s.items.find(i => i.skillId === id);
        if (it) mut(it);
    });

    const { forget } = useSectionLayout(() => 'cooldown');
    const frameBlocks = useFrameBlocks(
        () => 'cooldown', () => look.value,
        l => setSec(s => { s.look = l as CooldownLook; }),
        () => setSec(s => { s.look = defaultCooldownSection().look; }),
    );
    const itemsOf = (keys: string[]) => keys.map(k => sec.value.items.find(i => itemKey(i) === k)).filter((i): i is CooldownItem => !!i);
    const openId = ref<number | null>(null);

    const nameOf = (id: number) => skillNameMap.value[id] ?? `技能 ${id}`;
    // A default skill goes back to its preset (cooldown, start CC), any other to the plain default.
    const defaultOf = (id: number) => defaultCooldownSection().items.find(i => i.skillId === id) ?? defaultCooldownItem(id);

    function add(id: number) {
        setSec(s => { if (!s.items.some(i => i.skillId === id)) s.items.push(defaultOf(id)); });
        openId.value = id;
    }
    const reset = (id: number) => setSec(s => {
        const i = s.items.findIndex(x => x.skillId === id);
        if (i >= 0) s.items[i] = defaultOf(id);
    });
    function remove(it: CooldownItem) {
        setSec(s => { s.items = s.items.filter(x => x.skillId !== it.skillId); });
        forget(itemKey(it));
        if (openId.value === it.skillId) openId.value = null;
    }
    function setSecs(id: number, raw: string) {
        const n = roundTenth(Number(raw));
        if (Number.isFinite(n) && n >= 1) setItem(id, it => { it.cooldownSec = Math.min(3600, n); });
    }

    const picking = ref(false);
    const filter = ref<'all' | 'arcana'>('all');
    const openPicker = () => { filter.value = 'all'; picking.value = true; };
    const skills = computed((): PickerItem[] => Object.entries(skillNameMap.value)
        .map(([id, name]) => ({ id: Number(id), name }))
        // An old db cannot tell player skills apart: list them all rather than none.
        .filter(s => playerSkillIds.value.size === 0 || playerSkillIds.value.has(s.id))
        .filter(s => filter.value === 'all' || (s.id >= ARCANA_SKILLS.lo && s.id <= ARCANA_SKILLS.hi))
        .sort((a, b) => a.id - b.id)
        .map(s => {
            const a = ARCANA_BY_SKILL[s.id];
            return { ...s, sub: a ? ARCANA_NAMES[a] : String(s.id) };
        }));
    const markOf = (id: number): PickerMark => sec.value.items.some(i => i.skillId === id) ? 'added' : '';
    const onPick = (id: number) => { picking.value = false; add(id); };
    return {
        ...frameBlocks, sec, itemsOf, openId, nameOf, setItem, reset, remove, setSecs,
        picking, filter, openPicker, skills, markOf, onPick,
    };
}
