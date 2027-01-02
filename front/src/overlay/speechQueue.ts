import type { OwnVoice, VoiceSettings } from '@/lib/overlaySettings';

const MAX_WAIT_MS = 5000;
/** A second of a countdown is not said into the next one. */
const COUNT_WAIT_MS = 700;
const MIN_STUCK_MS = 10_000;
const STUCK_MS_PER_CHAR = 600;
// A sound's length is unknown here; `text` says nothing about it.
const SOUND_STUCK_MS = 60_000;
const FALLBACK_LANG = 'zh-TW';

/** `sound`: a .wav played instead, `text` the fallback. `first`: ahead of the others waiting. `own`: its speed and volume where they differ. `count`: a second of a countdown. `over`: asked at its turn, whether what it tells of has ended. */
export interface SpeechOptions { sound?: string; first?: boolean; own?: OwnVoice; count?: boolean; over?: () => boolean }
export interface SpeechLine extends SpeechOptions { text: string }

interface Pending extends SpeechLine { v: VoiceSettings; queuedAt: number }

/** A voice of another language says nothing of a Chinese text. */
function pickVoice(synth: SpeechSynthesis, name: string, text: string): SpeechSynthesisVoice | undefined {
    const voices = synth.getVoices();
    const picked = voices.find(x => x.name === name);
    if (picked && (picked.lang.startsWith('zh') || !/\p{Script=Han}/u.test(text))) return picked;
    return voices.find(x => x.lang.startsWith(FALLBACK_LANG)) ?? voices.find(x => x.lang.startsWith('zh')) ?? picked;
}

function makeUtterance(text: string): SpeechSynthesisUtterance {
    return typeof SpeechSynthesisUtterance === 'function'
        ? new SpeechSynthesisUtterance(text)
        : ({ text } as SpeechSynthesisUtterance);
}

/**
 * Speaks one at a time; an item that waited over 5 s for its turn is dropped as stale.
 * The plain texts waiting at a turn are said as one utterance. `clipOf`: the file made of a text at its own speed.
 */
export function createSpeechQueue(synth: SpeechSynthesis | null, now: () => number, clipOf: (text: string, rate?: number) => string | undefined = () => undefined) {
    const queue: Pending[] = [];
    let speaking = false;
    let epoch = 0;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    const rateOf = (x: Pending) => x.own?.rate ?? x.v.rate;
    const volumeOf = (x: Pending) => x.own?.volume ?? x.v.volume;

    function clearWatchdog() {
        if (watchdog !== undefined) clearTimeout(watchdog);
        watchdog = undefined;
    }

    function next() {
        if (!synth) return;
        const fresh = queue.splice(0).filter(x => now() - x.queuedAt <= (x.count ? COUNT_WAIT_MS : MAX_WAIT_MS) && !x.over?.());
        const item = fresh[0];
        if (!item) { speaking = false; clearWatchdog(); return; }
        // A sound plays alone; else every waiting text said alike goes now and the rest keep their place.
        const along = (x: Pending) => x === item || (!item.sound && !x.sound && rateOf(x) === rateOf(item) && volumeOf(x) === volumeOf(item));
        queue.push(...fresh.filter(x => !along(x)));
        const text = [...new Set(fresh.filter(along).map(x => x.text))].join('，');
        speaking = true;
        const mine = epoch;
        const u = makeUtterance(text);
        // Not a Web Speech property: the native side plays this file.
        if (item.sound) (u as SpeechSynthesisUtterance & { sound?: string }).sound = item.sound;
        const voice = pickVoice(synth, item.v.voiceName, text);
        if (voice) u.voice = voice;
        u.rate = rateOf(item);
        u.volume = volumeOf(item) / 100;
        let finished = false;
        const done = () => {
            if (finished || mine !== epoch) return;
            finished = true;
            clearWatchdog();
            next();
        };
        u.onend = done;
        u.onerror = done;
        clearWatchdog();
        // A synth that never fires onend/onerror would block the queue for good.
        watchdog = setTimeout(() => {
            if (finished || mine !== epoch) return;
            synth.cancel();
            done();
        }, item.sound ? SOUND_STUCK_MS : Math.max(MIN_STUCK_MS, text.length * STUCK_MS_PER_CHAR));
        synth.speak(u);
    }

    function add(asked: SpeechLine, v: VoiceSettings) {
        const line = { ...asked, sound: asked.sound || clipOf(asked.text, asked.own?.rate) };
        // One file for the whole party: once is enough.
        if (line.sound && queue.some(x => x.sound === line.sound)) return;
        const at = line.first ? queue.findIndex(x => !x.first) : -1;
        queue.splice(at < 0 ? queue.length : at, 0, { ...line, v, queuedAt: now() });
    }

    /** Queues all before the first starts, so lines due together merge. */
    function sayAll(lines: SpeechLine[], v: VoiceSettings) {
        if (!synth) return;
        for (const l of lines) add(l, v);
        if (!speaking) next();
    }

    return {
        say(text: string, v: VoiceSettings, o: SpeechOptions = {}) { sayAll([{ ...o, text }], v); },
        sayAll,
        cancel() {
            epoch++;
            clearWatchdog();
            queue.length = 0;
            speaking = false;
            synth?.cancel();
        },
    };
}
