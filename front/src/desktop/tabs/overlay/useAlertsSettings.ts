import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { condNameMap } from '@/store';
import { ccName } from '@/lib/util';
import { fillMessage } from '@/lib/alertRules';
import { pickedVoice, type AlertKind, type AlertRule, type AlertsOverlaySettings, type VoicePick, type VoiceSettings } from '@/lib/overlaySettings';
import { prepareVoice } from '@/lib/voiceApi';
import { createSpeechQueue } from '@/overlay/speechQueue';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import { DEFAULT_CC_ID } from './ruleSummary';

// The model takes a few seconds to load.
const CLIP_WAIT_MS = 300;
const CLIP_TRIES = 100;

export const setAlerts = (mut: (a: AlertsOverlaySettings) => void) => updateOverlaySettings(s => mut(s.alerts));
export const setVoice = (mut: (v: VoiceSettings) => void) => updateOverlaySettings(s => mut(s.voice));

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
    const voiceItems = computed(() => [
        { value: '', title: '預設（中文）' },
        ...voices.value.map(v => ({ value: v.name, title: `${v.name} (${v.lang})` })),
    ]);
    /** A sentence is being made by the AI voice, to be played once it is there. */
    const making = ref(false);
    let asked = 0;
    async function clipOf(text: string, v: VoicePick, wanted: () => boolean): Promise<string> {
        for (let i = 0; i < CLIP_TRIES && wanted(); i++) {
            const r = await prepareVoice('settings', v, [text]);
            if (r.clips[text] || !r.left || !r.ready) return r.clips[text] ?? '';
            await new Promise(done => { setTimeout(done, CLIP_WAIT_MS); });
        }
        return '';
    }
    /** In the voice the reminders use; `choosing` in the one picked just now. */
    const speak = (text: string, sound: string, choosing = false) => {
        queue.cancel();
        const mine = ++asked;
        const v = overlaySettings.value.voice;
        const play = (file: string) => queue.say(text, v, file ? { sound: file } : {});
        making.value = !sound && v.ai.on;
        if (!making.value) { play(sound); return; }
        void clipOf(text, (!choosing && v.ai.made) || pickedVoice(v), () => mine === asked).catch(() => '').then(file => {
            if (mine !== asked) return;
            making.value = false;
            play(file);
        });
    };
    const preview = (message: string, ccId: number, kind: AlertKind = 'countdown', sound = '', choosing = false) => {
        speak(fillMessage(message, { sec: 15, name: '測試', cc: nameOf(ccId) }, kind), sound, choosing);
    };
    return { nameOf, rules, editing, addRule, patchRule, removeRule, voiceItems, preview, speak, making };
}
