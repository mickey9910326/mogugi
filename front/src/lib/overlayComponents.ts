import { groupIdsOf, groupMembers } from './overlayGroups';
import type { ComponentId, OverlayLayout, OverlayState } from './overlayProtocol';
import type { OverlaySettings } from './overlaySettings';
import { BALL_ITEM, defaultCcSection, FAITH_ITEM, itemKey, SAFE_ROOM_ITEM, unitId, type CcItem, type CcLook, type CooldownItem, type SectionId } from './overlaySections';

export type ComponentKind = 'dps' | 'section' | 'unit' | 'group' | 'alerts' | 'rocks' | 'orbs';

export interface ComponentDef {
    id: ComponentId;
    name: string;
    kind: ComponentKind;
    defaultLayout: OverlayLayout;
    /** Sections and units. */
    section?: SectionId;
    /** Units: the item key. */
    key?: string;
    /** Groups: the member keys in order. */
    keys?: string[];
}

/** Item name for a unit title. */
export type ItemNamer = (section: SectionId, key: string, item: CcItem | CooldownItem) => string;

/** The narrowest frame, one icon wide; Go's ValidOverlayLayout has the same limit. */
export const MIN_WIDTH = 48;

/** Draw order of the sections. */
export const SECTION_ORDER: readonly SectionId[] = ['ccBoss', 'ccSelf', 'ccParty', 'cooldown', 'burst', 'misc'];
export const COMPONENT_NAMES: Record<SectionId | FixedId, string> = {
    dps: '簡易戰鬥資訊', ccBoss: 'BOSS CC', ccSelf: '自身 CC', ccParty: '隊伍 CC',
    cooldown: '技能冷卻', burst: '爆發提示', misc: '雜項', alerts: '提醒',
    rocks: '二王 50% 隕石（開發中）', orbs: '四王 65% 三球（分裂的衝突）',
};

type FixedId = 'dps' | 'alerts' | 'rocks' | 'orbs';
const FIXED: Record<FixedId, OverlayLayout> = {
    dps: { enabled: true, anchor: 'tr', x: -24, y: 24, width: 355, maxRows: 8 },
    alerts: { enabled: true, anchor: 'tr', x: -672, y: 301, width: 320, maxRows: 4 },
    rocks: { enabled: false, anchor: 'center', x: 330, y: -60, width: 200, maxRows: 1 },
    orbs: { enabled: true, anchor: 'center', x: 364, y: 90, width: 267, maxRows: 1 },
};
/** The frames that are always there; 雜項 is one for each item (see miscLayouts). */
export const FIXED_FRAMES: readonly ComponentId[] = [...Object.keys(FIXED), ...SECTION_ORDER.filter(s => s !== 'misc')];
const isFixedId = (id: ComponentId): id is FixedId => Object.hasOwn(FIXED, id);

/** A 雜項 frame in the row at the top; from the right, so the row keeps clear of the lists on the left of a narrow screen. */
const misc = (n: number, x: number, width: number, names: CcLook['names']): OverlayLayout => ({
    enabled: true, anchor: 'tr', x, y: 185, width, maxRows: 1,
    frame: JSON.stringify({ n, name: '', titleOn: false, look: { ...defaultCcSection('misc').look, size: 'xl', names } }),
});
const PRESET: Record<string, OverlayLayout> = {
    ccBoss: { enabled: true, anchor: 'tl', x: 184, y: 116, width: 300, maxRows: 1 },
    ccSelf: { enabled: true, anchor: 'tl', x: 184, y: 234, width: 583, maxRows: 1 },
    ccParty: {
        enabled: true, anchor: 'tl', x: 184, y: 387, width: 582, maxRows: 8,
        order: ['680', '192', '193', '63', '1121', '1150', '476', '471', '1225', '1120', '1123', '1145', '1174', '1221'],
    },
    burst: { enabled: true, anchor: 'tr', x: -726, y: 185, width: 265, maxRows: 1, order: ['900206', '900207', '516', '803'] },
    cooldown: { enabled: true, anchor: 'bl', x: 26, y: -38, width: 149, maxRows: 6, order: ['59005', '59143', '59123', '59163'] },
    misc: { enabled: true, anchor: 'center', x: -128, y: -309, width: 120, maxRows: 1 },
    [unitId('misc', `${FAITH_ITEM}`)]: misc(1, -1383, 48, 'label'),
    [unitId('misc', `${SAFE_ROOM_ITEM}`)]: misc(2, -1244, 56, 'none'),
    [unitId('misc', `${BALL_ITEM}`)]: misc(3, -1139, 56, 'label'),
};
const UNIT: OverlayLayout = { enabled: true, anchor: 'tl', x: 0, y: 0, width: 120, maxRows: 1 };
/** An id with no preset starts in the middle of the screen, where it is easy to find. */
const NEW_WIDGET: OverlayLayout = { enabled: true, anchor: 'center', x: 0, y: 0, width: 260, maxRows: 6 };

const isUnitId = (id: ComponentId) => SECTION_ORDER.some(s => id.startsWith(s + '-'));

export function defaultLayoutOf(id: ComponentId): OverlayLayout {
    if (isFixedId(id)) return FIXED[id];
    return PRESET[id] ?? (isUnitId(id) ? UNIT : NEW_WIDGET);
}

export const sectionItems = (s: OverlaySettings, sec: SectionId): (CcItem | CooldownItem)[] =>
    sec === 'cooldown' ? s.cooldown.items : s[sec].items;

const labelOf: ItemNamer = (_s, key, item) => ('label' in item && item.label) || key;

/** The fixed sections, then one unit per item that has a stored unit layout; 雜項 has units only (see miscLayouts). */
export function componentsOf(
    s: OverlaySettings, layouts: OverlayState['layout'] | undefined, nameOf: ItemNamer = labelOf,
): ComponentDef[] {
    const fixed = (id: FixedId): ComponentDef =>
        ({ id, name: COMPONENT_NAMES[id], kind: id, defaultLayout: FIXED[id] });
    const sections = SECTION_ORDER.filter(sec => sec !== 'misc').map((sec): ComponentDef =>
        ({ id: sec, name: COMPONENT_NAMES[sec], kind: 'section', defaultLayout: PRESET[sec], section: sec }));
    const units: ComponentDef[] = [];
    for (const sec of SECTION_ORDER) {
        const items = sectionItems(s, sec);
        const keys = items.map(itemKey);
        const name = (key: string) => nameOf(sec, key, items[keys.indexOf(key)]);
        for (const key of keys) {
            const id = unitId(sec, key);
            if (!layouts?.[id]) continue;
            units.push({ id, name: sec === 'misc' ? name(key) : `${COMPONENT_NAMES[sec]}・${name(key)}`, kind: 'unit', defaultLayout: UNIT, section: sec, key });
        }
        for (const id of sec === 'misc' ? [] : groupIdsOf(sec, layouts)) {
            const members = groupMembers(sec, id, layouts, keys);
            if (!members.length) continue;
            units.push({
                id, name: `${COMPONENT_NAMES[sec]}・${members.map(name).join('、')}`, kind: 'group', defaultLayout: UNIT, section: sec, keys: members,
            });
        }
    }
    return [fixed('dps'), ...sections, fixed('alerts'), fixed('rocks'), fixed('orbs'), ...units];
}

export function layoutOf(id: ComponentId, stored: OverlayState['layout'] | undefined): OverlayLayout {
    // The BOSS panel takes over the place of the old single CC component.
    const legacy = id === 'ccBoss' ? stored?.cc : undefined;
    const def = defaultLayoutOf(id);
    // The two mechanics shared one frame before; the second one goes below it.
    const field = stored?.field;
    if (!stored?.[id] && field && id === 'rocks') return field;
    if (!stored?.[id] && field && !field.dock && id === 'orbs') return { ...field, y: field.y + def.y - FIXED.rocks.y };
    return stored?.[id] ?? (legacy && { ...legacy, maxRows: def.maxRows }) ?? def;
}
