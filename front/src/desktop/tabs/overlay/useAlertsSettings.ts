import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { condNameMap } from '@/store';
import { ccName } from '@/lib/util';
import { fillMessage } from '@/lib/alertRules';
import { pickedVoice, type AlertKind, type AlertRule, type AlertsOverlaySettings, type OwnVoice, type VoicePick, type VoiceSettings } from '@/lib/overlaySettings';
import { voiceTitle } from '@/lib/voiceTitle';
import { prepareVoice } from '@/lib/voiceApi';
import { createSpeechQueue } from '@/overlay/speechQueue';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import { DEFAULT_CC_ID } from './ruleSummary';

/** The longest text to try a voice with; the backend makes no file of a longer one. */
const TRY_MAX = 100;
// The model takes a few seconds to load.
const CLIP_WAIT_MS = 300;
const CLIP_TRIES = 100;

export const setAlerts = (mut: (a: AlertsOverlaySettings) => void) => updateOverlaySettings(s => mut(s.alerts));
export const setVoice = (mut: (v: VoiceSettings) => void) => updateOverlaySettings(s => mut(s.voice), true);

/** One reminder's own speed or volume; undefined follows the rest again. */
export const setOwnVoice = (key: string, change: OwnVoice) => setVoice(v => {
    const { [key]: old, ...rest } = v.own ?? {};
    const next = { ...old, ...change };
    v.own = next.rate === undefined && next.volume === undefined ? rest : { ...rest, [key]: next };
});

/** The rule list and the voice settings of the alerts page. */
export function useAlertsSettings() {
    const nameOf = (id: number) => ccName(condNameMap.value, id);
    const rules = computed(() => overlaySettings.value.rules);

    let counter = 0;
    const newId = () => typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `r${Date.now().toString(36)}${(counter++).toString(36)}`;

    const editing = ref<string | null>(null);
    const addRule = () => {
        const rule: AlertRule = {
            id: newId(), enabled: true, kind: 'countdown', target: 'self', ccId: DEFAULT_CC_ID, times: [10], every: 30,
            conds: [], join: 'and', text: true, textMessage: '', voice: true, voiceMessage: '', textKeep: 5,
            dismiss: { condFails: false, ccEnds: false, replaced: false }, loud: false, dungeonOnly: true, sound: '',
        };
        updateOverlaySettings(s => { s.rules.push(rule); });
        editing.value = rule.id;
    };
    const patchRule = (rule: AlertRule) =>
        updateOverlaySettings(s => { s.rules = s.rules.map(r => r.id === rule.id ? rule : r); });
    const removeRule = (id: string) => {
        updateOverlaySettings(s => { s.rules = s.rules.filter(r => r.id !== id); });
        if (editing.value === id) editing.value = null;
    };

    const voices = ref<SpeechSynthesisVoice[]>([]);
    const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    const readVoices = () => {
        const all = synth?.getVoices() ?? [];
        voices.value = [...all].sort((a, b) =>
            Number(b.lang.startsWith('zh')) - Number(a.lang.startsWith('zh')));
    };
    onMounted(() => {
        readVoices();
        synth?.addEventListener?.('voiceschanged', readVoices);
    });
    const queue = createSpeechQueue(synth, () => Date.now());
    onBeforeUnmount(() => {
        synth?.removeEventListener?.('voiceschanged', readVoices);
        asked++;
        queue.cancel();
    });
    // Without a Chinese voice installed, all of them.
    const offered = computed(() => {
        const zh = voices.value.filter(v => v.lang.startsWith('zh'));
        return zh.length ? zh : voices.value;
    });
    const voiceItems = computed(() => [
        { value: '', title: '自動（中文）' },
        ...offered.value.map(v => ({ value: v.name, title: voiceTitle(v) })),
    ]);
    /** A sentence is being made by the AI voice, to be played once it is there. */
    const making = ref(false);
    /** The AI voice cannot read the last one, so the Windows voice says it. */
    const unread = ref(false);
    let asked = 0;
    async function clipOf(text: string, v: VoicePick, wanted: () => boolean): Promise<string> {
        for (let i = 0; i < CLIP_TRIES && wanted(); i++) {
            const r = await prepareVoice('settings', v, [{ text }]);
            if (r.clips[0]?.file || !r.left || !r.ready) {
                if (wanted()) unread.value = !!r.clips[0]?.windows;
                return r.clips[0]?.file ?? '';
            }
            await new Promise(done => { setTimeout(done, CLIP_WAIT_MS); });
        }
        return '';
    }
    /** In the voice the reminders use; `choosing` in the one picked just now, `windows` never in an AI voice. `key`: as that reminder is heard. */
    const speak = (text: string, sound: string, o: { choosing?: boolean; windows?: boolean; key?: string } = {}) => {
        queue.cancel();
        unread.value = false;
        const mine = ++asked;
        const v = overlaySettings.value.voice;
        const own: OwnVoice | undefined = o.key ? v.own?.[o.key] : undefined;
        const play = (file: string) => queue.say(text, v, { own, ...(file ? { sound: file } : {}) });
        making.value = !sound && v.ai.on && !o.windows;
        if (!making.value) { play(sound); return; }
        const voice = (!o.choosing && v.ai.made) || pickedVoice(v);
        void clipOf(text, own?.rate ? { ...voice, rate: own.rate } : voice, () => mine === asked).catch(() => '').then(file => {
            if (mine !== asked) return;
            making.value = false;
            play(file);
        });
    };
    const sampleOf = (message: string, ccId: number, kind: AlertKind = 'countdown') => fillMessage(message, { sec: 15, name: '測試', cc: nameOf(ccId) }, kind);
    const preview = (message: string, ccId: number, kind: AlertKind = 'countdown', sound = '', o: { choosing?: boolean; key?: string } = {}) => {
        speak(sampleOf(message, ccId, kind), sound, o);
    };
    /** What the voice being chosen is tried with while nothing is typed. */
    const tryHint = computed(() => sampleOf('', DEFAULT_CC_ID));
    const tryVoice = (typed: string, windows = false) => speak([...typed.trim()].slice(0, TRY_MAX).join('') || tryHint.value, '', { choosing: true, windows });
    return { nameOf, rules, editing, addRule, patchRule, removeRule, voiceItems, preview, speak, making, unread, tryHint, tryVoice };
}
