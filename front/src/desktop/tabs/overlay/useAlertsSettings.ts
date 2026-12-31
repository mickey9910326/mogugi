import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { condNameMap } from '@/store';
import { ccName } from '@/lib/util';
import { fillMessage } from '@/lib/alertRules';
import { defaultRules, type AlertKind, type AlertRule, type AlertsOverlaySettings, type VoiceSettings } from '@/lib/overlaySettings';
import { createSpeechQueue } from '@/overlay/speechQueue';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';
import { DEFAULT_CC_ID } from './ruleSummary';

export const ALERT_SIZES = [
    { value: 's', label: '小' },
    { value: 'm', label: '中' },
    { value: 'l', label: '大' },
] as const;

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
    // Puts back the default rules that were deleted; edited ones stay as they are.
    const missingDefaults = computed(() => defaultRules().filter(d => !rules.value.some(r => r.id === d.id)));
    const restoreDefaults = () => updateOverlaySettings(s => { s.rules.push(...missingDefaults.value); });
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
        queue.cancel();
    });
    const voiceItems = computed(() => [
        { value: '', title: '預設（中文）' },
        ...voices.value.map(v => ({ value: v.name, title: `${v.name} (${v.lang})` })),
    ]);
    const preview = (message: string, ccId: number, kind: AlertKind = 'countdown', sound = '') => {
        queue.cancel();
        const text = fillMessage(message, { sec: 15, name: '測試', cc: nameOf(ccId) }, kind);
        queue.say(text, overlaySettings.value.voice, sound ? { sound } : {});
    };
    return { nameOf, rules, editing, addRule, missingDefaults, restoreDefaults, patchRule, removeRule, voiceItems, preview };
}
