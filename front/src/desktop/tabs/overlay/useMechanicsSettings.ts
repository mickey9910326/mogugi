// The frame switches, the 機制 box and the sounds that rules and mechanics play.
import { skillOfKey } from '@/lib/ccNotices';
import { layoutOf } from '@/lib/overlayComponents';
import { defaultFieldLook, defaultOrbsLook, emptyNotice, type CcSectionId, type FieldLook, type NoticeKind, type OrbColor } from '@/lib/overlaySections';
import type { FaithSettings, SafeRoomSettings } from '@/lib/overlaySettings';
import { updateOverlaySettings } from '../../overlay/overlayLink';
import { useOverlayState } from '../../overlay/useOverlayState';

/** The mechanics that speak; also their sound targets, which are not rules. */
export const SAFE_ROOM = 'safeRoom';
export const FAITH = 'faith';
export type Spoken = typeof SAFE_ROOM | typeof FAITH;
export const isSpoken = (id: string): id is Spoken => id === SAFE_ROOM || id === FAITH;

export const soundName = (path: string) => path.split(/[\\/]/).pop() ?? '';

/** `path`: of the rule with id `target`, of a mechanic or of an item's reminder; '' speaks again. */
export const setSound = (target: string, path: string) => updateOverlaySettings(s => {
    const [cc, section, id, kind] = target.split('/');
    if (cc === 'cc' && kind) {
        const it = s[section as CcSectionId].items.find(x => x.id === Number(id));
        if (it) it.notices = { ...it.notices, [kind]: { ...emptyNotice(), ...it.notices?.[kind as NoticeKind], sound: path } };
        return;
    }
    const skill = skillOfKey(target);
    if (skill !== null) {
        const it = s.cooldown.items.find(x => x.skillId === skill);
        if (it) it.ready = { ...emptyNotice(), ...it.ready, sound: path };
        return;
    }
    const owner = isSpoken(target) ? s.mechanics[target] : s.rules.find(r => r.id === target);
    if (owner) owner.sound = path;
});

export const setSafeRoom = (mut: (r: SafeRoomSettings) => void) => updateOverlaySettings(s => mut(s.mechanics.safeRoom));
export const setFaith = (mut: (f: FaithSettings) => void) => updateOverlaySettings(s => mut(s.mechanics.faith));

/** The mechanics drawn without icons; each has a frame with its own look. */
export const FIELDS = ['rocks', 'orbs'] as const;
export type FieldId = typeof FIELDS[number];
export const isField = (id: string): id is FieldId => (FIELDS as readonly string[]).includes(id);
export const setFieldLook = (id: FieldId, mut: (l: FieldLook) => void) => updateOverlaySettings(s => mut(s.mechanics[id]));
export const resetFieldLook = (id: FieldId) => updateOverlaySettings(s => {
    if (id === 'orbs') s.mechanics.orbs = defaultOrbsLook();
    else s.mechanics[id] = defaultFieldLook();
});
export const setOrbColor = (key: OrbColor, color: string) => updateOverlaySettings(s => { s.mechanics.orbs[key] = color; });

export function setLead(id: Spoken, raw: string) {
    const n = Math.round(Number(raw));
    if (raw.trim() && Number.isFinite(n)) updateOverlaySettings(s => { s.mechanics[id].lead = Math.min(60, Math.max(1, n)); });
}

/** Whether a frame of the overlay is shown; the switch lives in its layout. */
export function useFrameSwitch() {
    const { state, setLayout } = useOverlayState();
    const frameOn = (id: string) => layoutOf(id, state.value?.layout).enabled;
    const setFrame = (id: string, on: boolean) => setLayout(id, { ...layoutOf(id, state.value?.layout), enabled: on });
    return { frameOn, setFrame };
}
