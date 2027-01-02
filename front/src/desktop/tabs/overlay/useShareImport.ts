import { computed, reactive, ref, shallowRef } from 'vue';
import { decodeShare, type ShareError, type SharePayload } from '@/lib/overlayShareCodec';
import {
    REGIONS, applyOps, mergeImport, undoOps, type Layouts, type RegionId, type RegionPick,
} from '@/lib/overlayShareMerge';
import { defaultOverlaySettings, type OverlaySettings } from '@/lib/overlaySettings';
import { overlayCustom, overlaySettings, setOverlayCustom, updateOverlaySettings } from '../../overlay/overlayLink';
import { useOverlayState } from '../../overlay/useOverlayState';

/** A reset leaves only the AI voice, which took a download and time to make. */
const kept = (fresh: OverlaySettings, own: OverlaySettings): OverlaySettings => ({ ...fresh, voice: { ...fresh.voice, ai: own.voice.ai } });

/** The steps of an import: read a pasted or loaded code, pick regions, apply, undo. A reset takes the same steps with the defaults. */
export function useShareImport() {
    const { state, replaceLayouts } = useOverlayState();

    const text = ref('');
    const error = ref<ShareError | null>(null);
    // Shallow: mergeImport structuredClones it, which fails on reactive proxies.
    const payload = shallowRef<SharePayload | null>(null);
    const picks = reactive({}) as Record<RegionId, RegionPick>;
    const applied = ref<{ regions: number; withPos: number } | null>(null);
    const undone = ref(false);
    const resetting = ref(false);

    let seq = 0;
    // Taken at apply time; dropped when the dialog closes.
    let snapshot: { settings: OverlaySettings; layouts: Layouts; ops: ReturnType<typeof mergeImport>; custom: boolean } | null = null;

    function reset() {
        seq++;
        text.value = '';
        error.value = null;
        payload.value = null;
        applied.value = null;
        undone.value = false;
        resetting.value = false;
        snapshot = null;
    }

    function startReset() {
        reset();
        resetting.value = true;
        for (const r of REGIONS) picks[r.id] = { import: true, position: r.hasPosition };
        const settings = defaultOverlaySettings();
        payload.value = { settingsV: settings.v, settings, layouts: {} };
    }

    /** Claims the next result; a later claim, a close or a re-paste drops earlier ones. */
    const claim = () => ++seq;
    const current = (mine: number) => mine === seq;

    async function parse(raw: string, mine = ++seq) {
        if (!raw.trim()) { error.value = null; return; }
        const r = await decodeShare(raw);
        if (mine !== seq) return;
        if (!r.ok) { error.value = r.error; return; }
        error.value = null;
        for (const reg of REGIONS) picks[reg.id] = { import: true, position: false };
        payload.value = r.payload;
    }

    function repaste() {
        seq++;
        text.value = '';
        error.value = null;
        payload.value = null;
    }

    function setAll(col: 'import' | 'position', on: boolean) {
        for (const r of REGIONS) {
            if (col === 'import') {
                picks[r.id].import = on;
                if (!on) picks[r.id].position = false;
            } else if (r.hasPosition && picks[r.id].import) {
                picks[r.id].position = on;
            }
        }
    }
    function onImportToggle(id: RegionId) {
        if (!picks[id].import) picks[id].position = false;
    }

    const importCount = computed(() => payload.value ? REGIONS.filter(r => picks[r.id]?.import).length : 0);

    function apply() {
        const p = payload.value;
        if (!p || importCount.value === 0) return;
        const eff: Partial<Record<RegionId, RegionPick>> = {};
        for (const r of REGIONS) eff[r.id] = { import: picks[r.id].import, position: r.hasPosition && picks[r.id].position };
        const layouts: Layouts = { ...(state.value?.layout ?? {}) };
        // Plain copies: reactive proxies cannot be structuredCloned.
        const settingsBefore = JSON.parse(JSON.stringify(overlaySettings.value)) as OverlaySettings;
        const r = mergeImport(settingsBefore, JSON.parse(JSON.stringify(layouts)) as Layouts, p, eff,
            resetting.value ? kept(p.settings, settingsBefore) : undefined);
        snapshot = { settings: settingsBefore, layouts: JSON.parse(JSON.stringify(layouts)) as Layouts, ops: r, custom: overlayCustom.value };
        replaceLayouts(r.saves, r.removes);
        // members stay local: an import never touches them.
        updateOverlaySettings(s => { Object.assign(s, r.settings, { members: s.members }); }, true);
        // With everything reset, the overlay follows the defaults of later versions again.
        setOverlayCustom(!resetting.value || REGIONS.some(x => !eff[x.id]!.import || (x.hasPosition && !eff[x.id]!.position)));
        applied.value = {
            regions: REGIONS.filter(x => eff[x.id]!.import).length,
            withPos: REGIONS.filter(x => eff[x.id]!.import && eff[x.id]!.position).length,
        };
    }

    function undo() {
        if (!snapshot) return;
        const u = undoOps(snapshot.layouts, applyOps(snapshot.layouts, snapshot.ops));
        replaceLayouts(u.saves, u.removes);
        const before = snapshot.settings;
        updateOverlaySettings(s => { Object.assign(s, JSON.parse(JSON.stringify(before)), { members: s.members }); }, true);
        setOverlayCustom(snapshot.custom);
        undone.value = true;
    }
    return {
        text, error, payload, picks, applied, undone, resetting, startReset, reset, claim, current, parse, repaste, setAll, onImportToggle,
        importCount, apply, undo,
    };
}
