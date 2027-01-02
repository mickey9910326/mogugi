import { ref, watch } from 'vue';
import { emitDesktop, onDesktopEvent } from '@/lib/desktopBridge';
import { isSetMember, setMember } from '@/lib/memberFilter';
import { OV } from '@/lib/overlayProtocol';
import {
    loadOverlayCustom, loadOverlaySettings, normalizeOverlaySettings, saveOverlayCustom, saveOverlaySettings, type OverlaySettings,
} from '@/lib/overlaySettings';
import { selectedTargetId } from '../tabs/battle/battleSelection';

export const overlaySettings = ref<OverlaySettings>(loadOverlaySettings());
/** Whether the player has changed anything of the overlay; until then every version's own defaults apply. */
export const overlayCustom = ref(loadOverlayCustom());

/** From the first change on everything is stored, here and in startFrameRecords; false follows the defaults again. */
export function setOverlayCustom(on: boolean): void {
    if (on === overlayCustom.value) return;
    overlayCustom.value = on;
    saveOverlayCustom(on);
    saveOverlaySettings(overlaySettings.value);
}

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function emitSettings() {
    void emitDesktop(OV.settings, plain(overlaySettings.value));
}

/**
 * Applies the mutation, persists the result and pushes it to the overlay windows.
 * `personal`: a change of the teammates or the voice, which is kept without making the overlay a custom one.
 */
export function updateOverlaySettings(mut: (s: OverlaySettings) => void, personal = false): void {
    const next = plain(overlaySettings.value);
    mut(next);
    overlaySettings.value = normalizeOverlaySettings(next);
    saveOverlaySettings(overlaySettings.value);
    if (!personal) setOverlayCustom(true);
    emitSettings();
}

const emitTarget = () => { void emitDesktop(OV.target, { targetId: selectedTargetId.value }); };

/** Announces the battle target and the settings to overlay windows; resolves to a stop function. */
export async function startOverlayLink(): Promise<() => void> {
    const stopWatch = watch(selectedTargetId, emitTarget);
    const off = await onDesktopEvent(OV.hello, () => {
        emitTarget();
        emitSettings();
    });
    const offMember = await onDesktopEvent(OV.setMember, p => {
        if (isSetMember(p)) updateOverlaySettings(s => { s.members = setMember(s.members, p.name, p.key, p.value); }, true);
    });
    // Frames moved or switched, here or in the overlay itself.
    const offFrames = await Promise.all([OV.setLayout, OV.removeLayout].map(name => onDesktopEvent(name, () => setOverlayCustom(true))));
    return () => {
        stopWatch();
        off?.();
        offMember?.();
        for (const f of offFrames) f?.();
    };
}
