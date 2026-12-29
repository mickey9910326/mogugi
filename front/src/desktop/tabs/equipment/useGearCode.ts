// useGearCode.ts — the code of the live gear, encoded again when something in it changes.
import { ref, watch } from 'vue';
import { encodeGear, type GearInput } from '@/lib/gearCode';

export function useGearCode(props: { input: Omit<GearInput, 'version' | 'now'> }) {
    const code = ref('');

    // Current life, mana and stamina move all through combat, and a new code drops
    // the user's text selection, so they do not count as a change.
    const panelKey = () => props.input.panel
        && JSON.stringify({ ...props.input.panel, life: 0, mana: 0, stamina: 0 });

    let latest = 0;
    // Field by field: freezing the page must not re-stamp an unchanged code.
    watch([
        () => props.input.equipment, () => props.input.totems, () => JSON.stringify(props.input.magicCircles), panelKey,
        () => props.input.profile, () => props.input.farm, () => props.input.name,
        () => props.input.conditions, () => props.input.extraSets,
        () => JSON.stringify(props.input.astrology), () => JSON.stringify(props.input.pets),
    ], async () => {
        const mine = ++latest;
        let next = '';
        // Before the snapshot an encode would claim "no equipment" for unread data.
        if (props.input.profile) {
            try {
                next = await encodeGear({ ...props.input, version: __APP_VERSION__, now: new Date() });
            } catch (e) {
                console.warn('equipment: gear code failed', e);
            }
        }
        if (mine === latest) code.value = next;
    }, { immediate: true });

    return { code };
}
