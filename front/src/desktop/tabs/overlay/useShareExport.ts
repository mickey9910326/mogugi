import { computed, onBeforeUnmount, ref } from 'vue';
import { DISCORD_LIMIT, encodeShare } from '@/lib/overlayShareCodec';
import { overlaySettings } from '../../overlay/overlayLink';
import { useOverlayState } from '../../overlay/useOverlayState';

/** The share code of the current settings, and copying it. */
export function useShareExport() {
    const { state } = useOverlayState();

    const text = ref('');
    const copied = ref(false);
    let timer: ReturnType<typeof setTimeout> | undefined;

    const count = computed(() => text.value.length.toLocaleString('en-US'));
    const tooLong = computed(() => text.value.length > DISCORD_LIMIT);

    async function refresh() {
        text.value = '';
        text.value = await encodeShare(overlaySettings.value, state.value?.layout);
    }
    function reset() {
        copied.value = false;
        clearTimeout(timer);
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(text.value);
        } catch {
            return;
        }
        copied.value = true;
        clearTimeout(timer);
        timer = setTimeout(() => { copied.value = false; }, 2000);
    }
    onBeforeUnmount(() => clearTimeout(timer));
    return { text, copied, count, tooLong, refresh, reset, copy };
}
