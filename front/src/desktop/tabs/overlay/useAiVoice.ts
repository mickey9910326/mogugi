import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { pickedVoice, sameVoice, type AiVoice, type VoiceModel } from '@/lib/overlaySettings';
import { generateVoice, getVoiceStatus, postVoice, prepareVoice, type VoiceClip, type VoiceStatus } from '@/lib/voiceApi';
import { clipKey, type VoiceLine } from '@/overlay/voiceClips';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';

export const VOICE_MODELS: { id: VoiceModel; name: string; note: string }[] = [
    { id: 'kokoro', name: 'Kokoro', note: '一百多種聲音，生成較慢' },
    { id: 'melo', name: 'Melo', note: '一種聲音' },
    { id: 'matcha', name: 'Matcha', note: '一種聲音，最快，不念英文' },
];

// The Chinese women of Kokoro from low to high, with how high each speaks.
const WOMEN = {
    低: [46, 29, 13, 15, 56, 17, 30, 8, 10, 22, 57, 28, 9],
    中: [45, 33, 24, 25, 7, 34, 4, 5, 6, 51, 50, 19, 21, 16, 38, 52, 47, 12, 18, 31, 27, 42, 20, 14],
    高: [3, 35, 32, 49, 26, 37, 48, 55, 53, 54, 36, 39, 43, 44, 40, 11, 41, 23],
};
/** Every voice of Kokoro; the last three are made for English. */
export const SPEAKERS: { sid: number; title: string }[] = [
    ...Object.entries(WOMEN).flatMap(([tone, list]) => list.map(sid => ({ sid, title: `女聲 ${sid - 2}（${tone}）` }))),
    ...Array.from({ length: 45 }, (_, i) => ({ sid: 58 + i, title: `男聲 ${i + 1}` })),
    ...Array.from({ length: 3 }, (_, sid) => ({ sid, title: `英文女聲 ${sid + 1}` })),
];

export const setAiVoice = (mut: (a: AiVoice) => void) => updateOverlaySettings(s => mut(s.voice.ai), true);
const mb = (n: number) => Math.round(n / 1e6);
const sizeText = (n: number) => (n === 0 ? '0 MB' : n < 1e7 ? `${Math.max(0.1, n / 1e6).toFixed(1)} MB` : `${mb(n)} MB`);
const POLL_MS = 1000;

/** The AI voice part of 語音提醒. `lines`: the sentences whose files the page asks about. */
export function useAiVoice(lines: () => VoiceLine[]) {
    const status = ref<VoiceStatus | null>(null);
    const error = ref('');
    const ai = computed(() => overlaySettings.value.voice.ai);

    async function take(from: Promise<VoiceStatus>) {
        try {
            status.value = await from;
            error.value = '';
        } catch (e) {
            error.value = e instanceof Error ? e.message : String(e);
        }
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    const asked = (list: VoiceLine[]) => list.slice(0, 500).map(x => ({ text: x.text, rate: x.rate }));
    /** What there is of each sentence in the voice in use, by clipKey. */
    const made = ref<ReadonlyMap<string, VoiceClip>>(new Map());
    async function look() {
        try {
            const list = asked(lines());
            const r = await prepareVoice('look', ai.value.made ?? picked.value, list);
            made.value = new Map(r.clips.map((c, i) => [clipKey(list[i].text, list[i].rate), c]));
        } catch { /* shown by the status */ }
    }
    const poll = () => { void take(getVoiceStatus()); if (ai.value.on) void look(); };
    const picked = computed(() => pickedVoice(overlaySettings.value.voice));
    onMounted(() => { poll(); timer = setInterval(poll, POLL_MS); });
    onBeforeUnmount(() => clearInterval(timer));

    const stateOf = (id: VoiceModel) => status.value?.models.find(m => m.id === id);
    const models = computed(() => VOICE_MODELS.map(m => {
        const s = stateOf(m.id);
        return {
            ...m, state: !s || s.state === 'missing' ? 0 : s.state === 'ready' ? 2 : 1, picked: ai.value.model === m.id,
            size: s?.state === 'ready' ? `已下載・占用 ${sizeText(s.disk)}` : s ? `下載 ${mb(s.size)} MB` : '下載',
            busy: s?.state === 'unpacking' ? '解壓縮中…' : s?.state === 'downloading' ? `下載中 ${Math.floor(s.got / s.size * 100)}%` : '',
            error: s?.error ? `下載失敗：${s.error}` : '',
        };
    }));
    /** The choice is not the voice in use. */
    const other = computed(() => !!ai.value.made && !sameVoice(ai.value.made, picked.value));
    /** The voice the reminders use. */
    const inUse = computed(() => {
        const m = ai.value.made;
        if (!m) return '';
        const name = VOICE_MODELS.find(x => x.id === m.model)!.name;
        const who = m.model === 'kokoro' ? ` ${SPEAKERS.find(x => x.sid === m.sid)?.title ?? ''}` : '';
        return `${name}${who}，音調 ${m.pitch}%，語速 ${m.rate.toFixed(2)}x`;
    });
    const complete = computed(() => !other.value && !!status.value?.total && status.value.ready === status.value.total);
    const modelReady = computed(() => stateOf(ai.value.model)?.state === 'ready');
    /** What is left to do, as a colour (0 plain, 1 good, 2 to do) with its words and the button for it. */
    const told = computed((): { tone: number; text: string; button: string } => {
        const s = status.value;
        if (!s) return { tone: 0, text: '', button: '生成' };
        if (!modelReady.value) return { tone: 2, text: '先下載一個模型', button: '生成' };
        if (!s.total) return { tone: 0, text: s.windows ? '句子都有念不出的字，用 Windows 語音念' : '開啟 Overlay 後才能生成', button: '生成' };
        const rest = s.windows ? `；另有 ${s.windows} 句有念不出的字，用 Windows 語音念` : '';
        if (other.value) return { tone: 2, text: `聲音改過了，生成後才會換。現在仍用 ${inUse.value}`, button: `用新聲音生成 ${s.total} 句` };
        if (complete.value) return { tone: 1, text: `${s.total} 句都生成好了${rest}`, button: '重新生成' };
        const button = `生成 ${s.total - s.ready} 句`;
        if (s.held) return { tone: 2, text: `打王時暫停生成，已完成 ${s.ready}／${s.total} 句`, button };
        if (s.working) return { tone: 2, text: `生成中，已完成 ${s.ready}／${s.total} 句`, button };
        return { tone: 2, text: `${s.total - s.ready} 句還沒生成，先用 Windows 語音念${rest}`, button };
    });
    /** The step to take next; 0 when all is done. */
    const step = computed(() => (!modelReady.value ? 1 : complete.value ? 0 : 3));
    const percent = computed(() => (status.value?.total ? Math.round(status.value.ready / status.value.total * 100) : 0));
    const space = computed(() => {
        const s = status.value?.space;
        return s && {
            total: sizeText(s.clipBytes + s.models + s.runtime), clips: `生成的語音（${s.clips} 個音檔）`, clipSize: sizeText(s.clipBytes),
            models: sizeText(s.models), runtime: sizeText(s.runtime), any: s.clips > 0,
        };
    });
    return {
        made, space, clear: () => take(postVoice('clear')),
        models, told, step, percent, modelReady,
        error: computed(() => error.value || (status.value?.error ? `生成失敗：${status.value.error}` : '')),
        /** All are there: the button makes them anew. */
        complete, other, inUse,
        canGenerate: computed(() => !!status.value?.total && !status.value.working && modelReady.value),
        working: computed(() => !!status.value?.working),
        pick: (id: VoiceModel) => setAiVoice(a => { a.model = id; }),
        download: (id: VoiceModel) => { setAiVoice(a => { a.model = id; }); void take(postVoice('download', id)); },
        remove: (id: VoiceModel) => take(postVoice('delete', id)),
        generate: () => {
            const v = picked.value;
            const again = complete.value;
            setAiVoice(a => { a.made = v; });
            return take(generateVoice(v, asked(lines()), { all: true, again }));
        },
        /** Only the sentences of one reminder, in the voice in use. */
        generateOne: (key: string) => {
            const v = ai.value.made ?? picked.value;
            setAiVoice(a => { a.made = v; });
            return take(generateVoice(v, asked(lines().filter(x => x.key === key)), {}));
        },
    };
}
