// The frame switches, the 機制 box and the sounds that rules and mechanics play.
import { layoutOf } from '@/lib/overlayComponents';
import type { SafeRoomSettings } from '@/lib/overlaySettings';
import { updateOverlaySettings } from '../../overlay/overlayLink';
import { useOverlayState } from '../../overlay/useOverlayState';

/** The sound target that is not a rule. */
export const SAFE_ROOM = 'safeRoom';

export const soundName = (path: string) => path.split(/[\\/]/).pop() ?? '';

/** `path`: of the rule with id `target`, or of 安全屋; '' speaks again. */
export const setSound = (target: string, path: string) => updateOverlaySettings(s => {
    const owner = target === SAFE_ROOM ? s.mechanics.safeRoom : s.rules.find(r => r.id === target);
    if (owner) owner.sound = path;
});

export const setSafeRoom = (mut: (r: SafeRoomSettings) => void) => updateOverlaySettings(s => mut(s.mechanics.safeRoom));

const SECONDS = { from: [5, 60], lead: [1, 60] } as const;
export function setSafeRoomSeconds(key: keyof typeof SECONDS, raw: string) {
    const n = Math.round(Number(raw));
    const [lo, hi] = SECONDS[key];
    if (raw.trim() && Number.isFinite(n)) setSafeRoom(r => { r[key] = Math.min(hi, Math.max(lo, n)); });
}

/** Whether a frame of the overlay is shown; the switch lives in its layout. */
export function useFrameSwitch() {
    const { state, setLayout } = useOverlayState();
    const frameOn = (id: string) => layoutOf(id, state.value?.layout).enabled;
    const setFrame = (id: string, on: boolean) => setLayout(id, { ...layoutOf(id, state.value?.layout), enabled: on });
    return { frameOn, setFrame };
}
