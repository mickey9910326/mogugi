// Which sentences the overlay may speak, and the files made of them ahead of time.
import { spokenWords } from '@/lib/alertRules';
import { noticeWords, NOTICE_SECTIONS } from '@/lib/ccNotices';
import { FAITH_ITEM, NOTICE_KINDS, warnPoints, type CcItem } from '@/lib/overlaySections';
import { pickedVoice, type OverlaySettings, type VoiceSettings } from '@/lib/overlaySettings';
import { prepareVoice } from '@/lib/voiceApi';

/** The most the backend takes in one request. */
const MAX_TEXTS = 500;
const CHECK_MS = 2000;
const RETRY_MS = 10_000;

export interface VoiceNames { own: string; mates: string[]; ccNameOf: (id: number) => string; itemNameOf: (item: CcItem) => string }

/** The sentences known beforehand; those with a teammate's name come last, and only when wanted. */
export function voiceTexts(s: OverlaySettings, n: VoiceNames): { texts: string[]; named: string[] } {
    const plain = new Set<string>();
    const named = new Set<string>();
    const own = n.own ? [n.own] : [];
    const mates = s.voice.ai.names ? n.mates : [];
    const add = (names: string[], say: (name: string) => string) => {
        const probe = say('\0');
        if (!probe.includes('\0')) plain.add(probe);
        else for (const x of names) (x === n.own ? plain : named).add(say(x));
    };
    // Told up to two seconds late, a mechanic says what is really left.
    const counted = (name: string, lead: number) => {
        for (const sec of [lead, lead - 1, lead - 2]) if (sec > 0) plain.add(`${name} ${sec} 秒`);
    };

    const { safeRoom, faith } = s.mechanics;
    if (safeRoom.voice && !safeRoom.sound) counted('安全屋', safeRoom.lead);
    if (faith.voice && !faith.sound && s.misc.items.some(i => i.id === FAITH_ITEM && i.enabled)) counted('信念', faith.lead);
    if (safeRoom.sayName) add([...own, ...mates], x => x);

    for (const sec of NOTICE_SECTIONS) for (const it of s[sec].items) {
        if (!it.enabled) continue;
        const names = sec === 'ccParty' ? mates : sec === 'ccBoss' ? [] : own;
        for (const kind of NOTICE_KINDS) {
            const x = it.notices?.[kind];
            if (!x?.voice || x.sound) continue;
            for (const at of kind === 'warn' ? warnPoints(it) : [0]) {
                add(names, name => noticeWords(x, kind, sec === 'ccParty', { name, cc: n.itemNameOf(it), label: it.label, sec: at }).voiceText);
            }
        }
    }
    for (const r of s.rules) {
        if (!r.enabled || !r.voice || r.sound) continue;
        const names = r.target === 'self' ? own : r.target === 'party' ? mates : r.target === 'all' ? [...own, ...mates] : [];
        for (const sec of r.kind === 'countdown' ? r.times : [0]) {
            add(names, name => spokenWords(r, { sec, name, cc: n.ccNameOf(r.ccId) }));
        }
    }
    const texts = [...plain, ...named].filter(t => t.trim()).slice(0, MAX_TEXTS);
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
        if (!v.ai.on && !sig) return;
        if (busy || (nowMs < nextAt && hold === held)) return;
        nextAt = nowMs + CHECK_MS;
        const list = v.ai.on ? texts() : { texts: [], named: [] };
        // The names of a new party follow by themselves, once the player has generated this voice.
        const auto = v.ai.made ? list.named : [];
        const voice = v.ai.made ?? pickedVoice(v);
        const next = JSON.stringify([v.ai.on, voice, list.texts, auto]);
        if (next === sig && hold === held && (hold || left === 0)) return;
        if (next !== sig) clips = {};
        busy = true;
        const mine = turn;
        try {
            const r = await prepare('overlay', voice, list.texts, hold, auto);
            if (mine !== turn) return;
            ({ clips, left } = r);
            sig = v.ai.on ? next : '';
            held = hold;
        } catch {
            nextAt = nowMs + RETRY_MS;
        } finally {
            busy = false;
        }
    }
    return { of: (text: string): string | undefined => clips[text], update, stop: () => { turn++; clips = {}; } };
}
