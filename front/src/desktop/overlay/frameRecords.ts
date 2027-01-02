import { watch } from 'vue';
import { missingDefaults, missingFrameRecords } from '@/lib/overlayFrames';
import { overlayCustom, overlaySettings } from './overlayLink';
import { useOverlayState } from './useOverlayState';

/**
 * Gives every pulled frame without a record a default name and number, via replaceLayouts. Once the player has
 * changed anything, the frames left alone are stored too, so that later defaults move none of them.
 */
export function startFrameRecords(): () => void {
    const { state, replaceLayouts } = useOverlayState();
    // JSON of the last saves sent; kept until a state arrives with nothing missing.
    let sent = '';
    return watch(
        () => [state.value?.layout, overlaySettings.value, overlayCustom.value] as const,
        ([layout, settings, custom]) => {
            if (!layout) return;
            const saves = { ...(custom ? missingDefaults(layout) : {}), ...missingFrameRecords(settings, layout) };
            if (Object.keys(saves).length === 0) { sent = ''; return; }
            const json = JSON.stringify(saves);
            if (json === sent) return;
            sent = json;
            replaceLayouts(saves, []);
        },
        { immediate: true, deep: true },
    );
}
