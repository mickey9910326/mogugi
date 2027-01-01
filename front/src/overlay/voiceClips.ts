// Which sentences the overlay may speak, and the files made of them ahead of time.
import { spokenWords } from '@/lib/alertRules';
import { noticeKey, noticeWords, NOTICE_SECTIONS, readyKey, spokenCount } from '@/lib/ccNotices';
import { GROUP_NAMES } from '@/lib/partyNotices';
import { readyWords } from '@/lib/cooldownReady';
import { ballSecs } from '@/lib/lightningBall';
import { BALL_ITEM, FAITH_ITEM, NOTICE_KINDS, warnPoints, type CcItem } from '@/lib/overlaySections';
import { FIRST_SEC } from '@/lib/safeRoom';
import { pickedVoice, type OverlaySettings, type VoiceSettings } from '@/lib/overlaySettings';
import { prepareVoice, type VoiceText } from '@/lib/voiceApi';

/** The most the backend takes in one request. */
const MAX_LINES = 500;
const CHECK_MS = 2000;
const RETRY_MS = 10_000;
/** The hits a ball comes with, and those it can have left. */
const BALLS = [10, 8];
const HITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export interface VoiceNames { own: string; mates: string[]; ccNameOf: (id: number) => string; itemNameOf: (item: CcItem) => string; skillNameOf: (id: number) => string }

/** One sentence of a reminder; `key` as its sound target. `named`: it has a name that is made by itself. */
export interface VoiceLine { key: string; text: string; rate?: number; named: boolean }
/** One file: the same words at another speed are another. */
export const clipKey = (text: string, rate?: number): string => `${rate ?? ''}|${text}`;

/** Every sentence known beforehand, by reminder. */
export function voiceLines(s: OverlaySettings, n: VoiceNames): VoiceLine[] {
    const out: VoiceLine[] = [];
    let key = '';
    const put = (text: string, named = false) => { if (text.trim()) out.push({ key, text, named, rate: s.voice.own?.[key]?.rate }); };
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
        if (!it.enabled || (sec === 'ccSelf' && s.ccParty.withSelf)) continue;
        const names = sec === 'ccParty' ? (s.ccParty.withSelf ? [...own, ...mates] : mates) : sec === 'ccBoss' ? [] : own;
        for (const kind of NOTICE_KINDS) {
            const x = it.notices?.[kind];
            if (!x?.voice || x.sound) continue;
            key = noticeKey(sec, it.id, kind);
            if (it.id === BALL_ITEM) {
                const at = kind === 'warn' ? HITS.map(hits => ({ sec: it.warnSec, hits, count: it.count })) : BALLS.map(hits => ({ sec: ballSecs(hits), hits }));
                new Set(at.map(v => noticeWords(x, kind, false, { name: '', cc: n.itemNameOf(it), label: it.label, ...v }).voiceText)).forEach(t => put(t));
                if (kind === 'warn' && it.count) for (let sec = it.warnSec - 1; sec > 0; sec--) put(spokenCount(sec));
                continue;
            }
            for (const at of kind === 'warn' ? warnPoints(it) : [0]) {
                const say = (name: string) => noticeWords(x, kind, sec === 'ccParty', { name, cc: n.itemNameOf(it), label: it.label, sec: at }).voiceText;
                add(names, say);
                if (sec === 'ccParty' && say('\0').includes('\0')) GROUP_NAMES.forEach(name => put(say(name)));
            }
        }
    }
    for (const it of s.cooldown.items) {
        const { ready } = it;
        if (!it.enabled || !ready?.voice || ready.sound) continue;
        key = readyKey(it.skillId);
        const skill = n.skillNameOf(it.skillId);
        for (const x of own) put(readyWords(ready, false, x, skill).voiceText);
        if (it.who !== 'self') add(mates, name => readyWords(ready, true, name, skill).voiceText);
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
export function voiceTexts(s: OverlaySettings, n: VoiceNames): VoiceText[] {
    const out = new Map<string, VoiceText>();
    for (const x of voiceLines(s, n).sort((a, b) => Number(a.named) - Number(b.named))) {
        const k = clipKey(x.text, x.rate);
        if (!out.has(k)) out.set(k, { text: x.text, rate: x.rate, auto: x.named });
    }
    return [...out.values()].slice(0, MAX_LINES);
}

/** Keeps the files of the sentences at hand. Off, or without a file, a sentence goes to the Windows voice. */
export function createVoiceClips(prepare: typeof prepareVoice = prepareVoice) {
    let clips: Record<string, string> = {};
    /** Some files are still to come. */
    let pending = false;
    let sig = '';
    let held = false;
    let nextAt = -Infinity;
    let busy = false;
    let turn = 0;

    async function update(v: VoiceSettings, lines: () => VoiceText[], hold: boolean, nowMs: number) {
        // Never used: the backend need not hear of it.
        const on = v.ai.on && !v.muted;
        if (!on && !sig) return;
        if (busy || (nowMs < nextAt && hold === held)) return;
        nextAt = nowMs + CHECK_MS;
        // The names of a new party follow by themselves, once the player has generated this voice.
        const list = on ? lines().map(x => ({ ...x, auto: !!x.auto && !!v.ai.made })) : [];
        const voice = v.ai.made ?? pickedVoice(v);
        const next = JSON.stringify([on, voice, list]);
        if (next === sig && hold === held && (hold || !pending)) return;
        if (next !== sig) clips = {};
        busy = true;
        const mine = turn;
        try {
            const r = await prepare('overlay', voice, list, hold);
            if (mine !== turn) return;
            pending = r.left > 0 || r.clips.some(c => !c.file && !c.windows);
            // None on the way, as after a failure: the player may have them made again.
            if (pending && !r.left) nextAt = nowMs + RETRY_MS;
            clips = {};
            r.clips.forEach((c, i) => { if (c.file) clips[clipKey(list[i].text, list[i].rate)] = c.file; });
            sig = on ? next : '';
            held = hold;
        } catch {
            nextAt = nowMs + RETRY_MS;
        } finally {
            busy = false;
        }
    }
    return { of: (text: string, rate?: number): string | undefined => clips[clipKey(text, rate)], update, stop: () => { turn++; clips = {}; } };
}
