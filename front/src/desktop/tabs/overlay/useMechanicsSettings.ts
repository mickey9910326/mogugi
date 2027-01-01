// The frame switches, the 機制 box and the sounds that rules and mechanics play.
import { layoutOf } from '@/lib/overlayComponents';
import { defaultFieldLook, emptyNotice, type CcSectionId, type FieldLook, type NoticeKind } from '@/lib/overlaySections';
import type { SafeRoomSettings } from '@/lib/overlaySettings';
import { updateOverlaySettings } from '../../overlay/overlayLink';
import { useOverlayState } from '../../overlay/useOverlayState';

/** The sound target that is not a rule. */
export const SAFE_ROOM = 'safeRoom';

export const soundName = (path: string) => path.split(/[\\/]/).pop() ?? '';

/** The sound target of a CC item's reminder; a rule id never has this form. */
export const noticeSound = (section: string, id: number, kind: NoticeKind) => `cc/${section}/${id}/${kind}`;

/** `path`: of the rule with id `target`, of 安全屋 or of a CC item's reminder; '' speaks again. */
export const setSound = (target: string, path: string) => updateOverlaySettings(s => {
    const [cc, section, id, kind] = target.split('/');
    if (cc === 'cc' && kind) {
        const it = s[section as CcSectionId].items.find(x => x.id === Number(id));
        if (it) it.notices = { ...it.notices, [kind]: { ...emptyNotice(), ...it.notices?.[kind as NoticeKind], sound: path } };
        return;
    }
    const owner = target === SAFE_ROOM ? s.mechanics.safeRoom : s.rules.find(r => r.id === target);
    if (owner) owner.sound = path;
});

export const setSafeRoom = (mut: (r: SafeRoomSettings) => void) => updateOverlaySettings(s => mut(s.mechanics.safeRoom));

/** The mechanics drawn without icons; each has a frame with its own look. */
export const FIELDS = ['rocks', 'orbs'] as const;
export type FieldId = typeof FIELDS[number];
export const isField = (id: string): id is FieldId => (FIELDS as readonly string[]).includes(id);
export const setFieldLook = (id: FieldId, mut: (l: FieldLook) => void) => updateOverlaySettings(s => mut(s.mechanics[id]));
export const resetFieldLook = (id: FieldId) => updateOverlaySettings(s => { s.mechanics[id] = defaultFieldLook(); });

export function setSafeRoomLead(raw: string) {
    const n = Math.round(Number(raw));
    if (raw.trim() && Number.isFinite(n)) setSafeRoom(r => { r.lead = Math.min(60, Math.max(1, n)); });
}

/** Whether a frame of the overlay is shown; the switch lives in its layout. */
export function useFrameSwitch() {
    const { state, setLayout } = useOverlayState();
    const frameOn = (id: string) => layoutOf(id, state.value?.layout).enabled;
    const setFrame = (id: string, on: boolean) => setLayout(id, { ...layoutOf(id, state.value?.layout), enabled: on });
    return { frameOn, setFrame };
}
