// Which sentences the overlay may speak, and the files made of them ahead of time.
import { spokenWords } from '@/lib/alertRules';
import { noticeWords, NOTICE_SECTIONS } from '@/lib/ccNotices';
import { FAITH_ITEM, NOTICE_KINDS, warnPoints, type CcItem } from '@/lib/overlaySections';
import { FIRST_SEC } from '@/lib/safeRoom';
import { pickedVoice, type OverlaySettings, type VoiceSettings } from '@/lib/overlaySettings';
import { prepareVoice } from '@/lib/voiceApi';

/** The most the backend takes in one request. */
const MAX_TEXTS = 500;
const CHECK_MS = 2000;
const RETRY_MS = 10_000;

export interface VoiceNames { own: string; mates: string[]; ccNameOf: (id: number) => string; itemNameOf: (item: CcItem) => string }

/** One sentence of a reminder; `key` as its sound target. `named`: it has a name that is made by itself. */
export interface VoiceLine { key: string; text: string; named: boolean }

/** Every sentence known beforehand, by reminder. */
export function voiceLines(s: OverlaySettings, n: VoiceNames): VoiceLine[] {
    const out: VoiceLine[] = [];
    let key = '';
    const put = (text: string, named = false) => { if (text.trim()) out.push({ key, text, named }); };
    const own = n.own ? [n.own] : [];
    const mates = s.voice.ai.names ? n.mates : [];
    const add = (names: string[], say: (name: string) => string) => {
        const probe = say('\0');
        if (!probe.includes('\0')) put(probe);
        else for (const x of names) put(say(x), s.voice.ai.names || x !== n.own);
    };
    // Told up to two seconds late, a mechanic says what is really left.
    const counted = (id: string, name: string, lead: number, first = lead) => {
        key = id;
        const late = [lead, lead - 1, lead - 2, ...(first < lead ? [first, first - 1] : [])];
        for (const sec of new Set(late)) if (sec > 0) put(`${name} ${sec} 秒`);
    };

    const { safeRoom, faith } = s.mechanics;
    if (safeRoom.voice && !safeRoom.sound) counted('safeRoom', '安全屋', safeRoom.lead, FIRST_SEC);
    if (faith.voice && !faith.sound && s.misc.items.some(i => i.id === FAITH_ITEM && i.enabled)) counted('faith', '信念', faith.lead);
    key = 'roomName';
    if (safeRoom.sayName) add([...own, ...mates], x => x);

    for (const sec of NOTICE_SECTIONS) for (const it of s[sec].items) {
        if (!it.enabled) continue;
        const names = sec === 'ccParty' ? mates : sec === 'ccBoss' ? [] : own;
        for (const kind of NOTICE_KINDS) {
            const x = it.notices?.[kind];
            if (!x?.voice || x.sound) continue;
            key = `cc/${sec}/${it.id}/${kind}`;
            for (const at of kind === 'warn' ? warnPoints(it) : [0]) {
                add(names, name => noticeWords(x, kind, sec === 'ccParty', { name, cc: n.itemNameOf(it), label: it.label, sec: at }).voiceText);
            }
        }
    }
    for (const r of s.rules) {
        if (!r.enabled || !r.voice || r.sound) continue;
        key = r.id;
        const names = r.target === 'self' ? own : r.target === 'party' ? mates : r.target === 'all' ? [...own, ...mates] : [];
        for (const sec of r.kind === 'countdown' ? r.times : [0]) {
            add(names, name => spokenWords(r, { sec, name, cc: n.ccNameOf(r.ccId) }));
        }
    }
    return out;
}

/** All of them once; those with a teammate's name come last, and only when wanted. */
export function voiceTexts(s: OverlaySettings, n: VoiceNames): { texts: string[]; named: string[] } {
    const lines = voiceLines(s, n);
    const plain = new Set(lines.filter(x => !x.named).map(x => x.text));
    const named = new Set(lines.filter(x => x.named && !plain.has(x.text)).map(x => x.text));
    const texts = [...plain, ...named].slice(0, MAX_TEXTS);
    return { texts, named: texts.filter(t => named.has(t)) };
}

/** Keeps the files of the sentences at hand. Off, or without a file, a sentence goes to the Windows voice. */
export function createVoiceClips(prepare: typeof prepareVoice = prepareVoice) {
    let clips: Record<string, string> = {};
    let left = 0;
    let sig = '';
    let held = false;
    let nextAt = -Infinity;
    let busy = false;
    let turn = 0;

    async function update(v: VoiceSettings, texts: () => { texts: string[]; named: string[] }, hold: boolean, nowMs: number) {
        // Never used: the backend need not hear of it.
        const on = v.ai.on && !v.muted;
        if (!on && !sig) return;
        if (busy || (nowMs < nextAt && hold === held)) return;
        nextAt = nowMs + CHECK_MS;
        const list = on ? texts() : { texts: [], named: [] };
        // The names of a new party follow by themselves, once the player has generated this voice.
        const auto = v.ai.made ? list.named : [];
        const voice = v.ai.made ?? pickedVoice(v);
        const next = JSON.stringify([on, voice, list.texts, auto]);
        if (next === sig && hold === held && (hold || left === 0)) return;
        if (next !== sig) clips = {};
        busy = true;
        const mine = turn;
        try {
            const r = await prepare('overlay', voice, list.texts, hold, auto);
            if (mine !== turn) return;
            ({ clips, left } = r);
            sig = on ? next : '';
            held = hold;
        } catch {
            nextAt = nowMs + RETRY_MS;
        } finally {
            busy = false;
        }
    }
    return { of: (text: string): string | undefined => clips[text], update, stop: () => { turn++; clips = {}; } };
}
