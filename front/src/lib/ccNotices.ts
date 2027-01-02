// Text and voice of the CC items, apart from the rules (進階提醒).
import type { EntityActor } from '@/eventActor';
import { APPEAR_FRESH_SEC } from './alertRules';
import type { Told } from './partyNotices';
import { activeCondition, outlasts } from './overlayModel';
import { partsText, sentenceParts, type Part } from './sentence';
import type { AlertRule, OverlaySettings } from './overlaySettings';
import {
    BALL_ITEM, BALL_MAX_SEC, itemKey, NOTICE_KINDS, warnPoints, type CcItem, type CcNotice, type CcSection, type CcSectionId, type NoticeKind,
} from './overlaySections';

/** The sections whose items can speak; 爆發提示 only draws. */
export const NOTICE_SECTIONS: readonly CcSectionId[] = ['ccBoss', 'ccSelf', 'ccParty', 'misc'];

/** A CC replaced by the next one is off for a moment, so the end is told only after this long. */
const GONE_AFTER_SEC = 0.5;
const NO_EXPIRY_SEC = 1e12;

const TEXT: Record<NoticeKind, string> = { appear: '{CC} 出現', warn: '{CC} 剩 {秒} 秒', gone: '{CC} 消失了' };
const SPOKEN: Record<NoticeKind, string> = { appear: '{CC}', warn: '{CC} {秒} 秒', gone: '{CC}消失' };
/** What the voice says as a countdown starts; the seconds after it are bare numbers. */
const COUNT_START = '籠罩 {秒}';
const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
/** 1 to 99 as they are spoken: a voice of another language says a bare digit in its own. */
export const spokenCount = (n: number): string =>
    (n >= 20 ? DIGITS[Math.floor(n / 10)] : '') + (n >= 10 ? '十' : '') + DIGITS[n % 10];
/** 籠罩之神的奇蹟 says the same both ways. */
const BALL: Partial<Record<NoticeKind, string>> = { appear: '籠罩出現 {秒} 秒', warn: '籠罩剩 {秒} 秒' };

/** The sentence used while the player has written none; a teammate's starts with the name. */
export const noticeTemplate = (way: 'text' | 'voice', kind: NoticeKind, party: boolean, ball: false | 'once' | 'count' = false): string =>
    (ball === 'count' && way === 'voice' && kind === 'warn' ? COUNT_START : ball && BALL[kind]) || (party ? '{名字} ' : '') + (way === 'text' ? TEXT : SPOKEN)[kind];

/** `hits`: still to take, only of 籠罩之神的奇蹟; `count`: it is counted down. */
export interface NoticeValues { name: string; cc: string; label: string; sec: number; hits?: number; count?: true }
/** Made-up values to show a reminder with. */
export const sampleValues = (it: CcItem, kind: NoticeKind): Pick<NoticeValues, 'sec' | 'hits' | 'count'> => {
    const sec = kind === 'warn' ? warnPoints(it)[0] : 0;
    return it.id !== BALL_ITEM ? { sec } : kind === 'warn' ? { sec, hits: 3, count: it.count } : { sec: BALL_MAX_SEC, hits: 10 };
};
/** What a notice says: the text names the CC in full, the voice by the short label of the item. */
export function noticeSentence(way: 'text' | 'voice', n: CcNotice, kind: NoticeKind, party: boolean, v: NoticeValues): Part[] {
    const own = way === 'text' ? n.textMessage : n.voiceMessage;
    const ball = v.hits !== undefined && (v.count ? 'count' : 'once');
    return sentenceParts(own || noticeTemplate(way, kind, party, ball), {
        名字: v.name, CC: way === 'text' ? v.cc : v.label || v.cc, 秒: v.count && way === 'voice' ? spokenCount(v.sec) : `${v.sec}`, ...(ball ? { 次數: `${v.hits}` } : {}),
    });
}
export const noticeWords = (n: CcNotice, kind: NoticeKind, party: boolean, v: NoticeValues) => ({
    text: partsText(noticeSentence('text', n, kind, party, v)), voiceText: partsText(noticeSentence('voice', n, kind, party, v)),
});

/** How a reminder is heard: a countdown goes on to 一. */
export const heardParts = (n: CcNotice, kind: NoticeKind, party: boolean, v: NoticeValues): Part[] => [
    ...noticeSentence('voice', n, kind, party, v),
    ...(v.count && kind === 'warn' ? Array.from({ length: v.sec - 1 }, (_, i) => [{ text: '，', filled: false }, { text: spokenCount(v.sec - 1 - i), filled: true }]).flat() : []),
];

export const noticeRuleId = (section: CcSectionId, item: CcItem): string => `cc:${section}:${itemKey(item)}`;
/** One reminder of an item, also its sound target; a rule id never has this form. */
export const noticeKey = (section: string, id: number, kind: NoticeKind): string => `cc/${section}/${id}/${kind}`;
/** The same of a cooldown that ended, and its rule id. */
export const readyKey = (skillId: number): string => `cd/${skillId}`;
export const skillOfKey = (key: string): number | null => (key.startsWith('cd/') ? Number(key.slice(3)) : null);
export const hasNotice = (item: CcItem): boolean => NOTICE_KINDS.some(k => item.notices?.[k]?.text || item.notices?.[k]?.voice);

/** How the text box treats the texts of each item: one at a time, gone once they no longer hold. */
export function noticeRules(s: OverlaySettings): AlertRule[] {
    const ids = [
        ...NOTICE_SECTIONS.flatMap(sec => s[sec].items.filter(hasNotice).map(it => ({ id: noticeRuleId(sec, it), ccId: it.id }))),
        ...s.cooldown.items.filter(it => it.ready?.text).map(it => ({ id: readyKey(it.skillId), ccId: 0 })),
    ];
    return ids.map(({ id, ccId }): AlertRule => ({
        id, enabled: true, kind: 'countdown', target: 'self', ccId, times: [], every: 1, conds: [], join: 'and',
        text: true, textMessage: '', voice: true, voiceMessage: '', textKeep: s.alerts.keep, loud: false,
        dismiss: { condFails: false, ccEnds: true, replaced: true }, dungeonOnly: true, sound: '',
    }));
}

interface Seen { on: boolean; left: number; offAt: number | null; held: Set<number> }

export interface NoticeInput {
    now: number;
    actors: Record<string, EntityActor>;
    /** The sections to judge now; the rest is forgotten, so nothing is told for leaving a dungeon. */
    sections: { id: CcSectionId; sec: CcSection; holders: { id: string; name: string }[] }[];
    ownArcana: number | null;
    arcanaOf: (id: string) => number | null;
    nameOf: (item: CcItem) => string;
}

export function createCcNotices() {
    const seen = new Map<string, Seen>();
    let lastNow = -Infinity;
    const hidden = (list: number[], own: number | null) => list.length > 0 && (own === null || !list.includes(own));

    /** `expected`: on how many players each group of reminders is watched. */
    function step(i: NoticeInput): { fires: Told[]; ccLive: Set<string>; expected: Map<string, number> } {
        if (i.now < lastNow) seen.clear();
        lastNow = i.now;
        const fires: Told[] = [];
        const expected = new Map<string, number>();
        const ccLive = new Set<string>();
        const kept = new Set<string>();
        for (const { id: section, sec, holders } of i.sections) for (const item of sec.items) {
            if (!item.enabled || !hasNotice(item) || hidden(item.arcana, i.ownArcana)) continue;
            const ruleId = noticeRuleId(section, item);
            const grouped = section === 'ccSelf' || section === 'ccParty';
            const groupOf = (kind: NoticeKind, at: number) => `${item.id}/${kind}/${at}`;
            for (const h of holders) {
                if (hidden(item.mateArcana, i.arcanaOf(h.id))) continue;
                const pair = `${ruleId}:${h.id}`;
                kept.add(pair);
                for (const kind of grouped ? NOTICE_KINDS : []) {
                    if (!item.notices?.[kind]?.text && !item.notices?.[kind]?.voice) continue;
                    for (const at of kind === 'warn' ? warnPoints(item) : [0]) expected.set(groupOf(kind, at), (expected.get(groupOf(kind, at)) ?? 0) + 1);
                }
                const was = seen.get(pair);
                const conds = i.actors[h.id]?.conditionMap ?? {};
                const cond = item.ids.map(id => activeCondition(conds, id, i.now)).find(c => c);
                const fire = (kind: NoticeKind, at: number, castKey: string) => {
                    const n = item.notices?.[kind];
                    if (!n?.text && !n?.voice) return;
                    const say = (name: string) => noticeWords(n, kind, section === 'ccParty', { name, cc: i.nameOf(item), label: item.label, sec: at });
                    fires.push({
                        ruleId, key: noticeKey(section, item.id, kind), actorId: h.id, sec: at, ...say(h.name),
                        voice: n.voice, showText: n.text, loud: !!n.textLook?.loud, look: n.textLook, sound: n.sound, castKey,
                        ...(grouped ? { group: groupOf(kind, at), name: h.name, say: x => ({ text: say(x.text).text, voiceText: say(x.voice).voiceText }) } : {}),
                    });
                };
                if (!cond) {
                    if (!was) { seen.set(pair, { on: false, left: 0, offAt: null, held: new Set() }); continue; }
                    if (was.on) {
                        was.offAt ??= i.now;
                        if (i.now - was.offAt < GONE_AFTER_SEC) continue;
                        was.on = false;
                        fire('gone', 0, `${pair}:gone`);
                    }
                    ccLive.add(`${pair}:gone`);
                    continue;
                }
                const endless = cond.Renewing || cond.DisableAt === 0 || cond.DisableAt >= NO_EXPIRY_SEC;
                const left = endless ? Infinity : cond.DisableAt - i.now;
                const castKey = `${pair}:${Math.round((cond.DisableAt - (cond.Shifted ?? 0)) * 1000) / 1000}`;
                ccLive.add(castKey);
                const held = was?.held ?? new Set<number>();
                for (const t of held) if (t < left) held.delete(t);
                if (!was?.on) {
                    if (i.now - cond.At <= APPEAR_FRESH_SEC) fire('appear', 0, castKey);
                } else {
                    for (const t of warnPoints(item)) if (was.left > t && t >= left) held.add(t);
                    // Held back while the 不提醒條件 CC carries it past its end; told late if that one drops.
                    if (held.size && !(item.renew > 0 && outlasts(conds, item.renew, cond.DisableAt, i.now))) {
                        const t = Math.min(...held);
                        held.clear();
                        fire('warn', t - left > 1 ? Math.ceil(left) : t, castKey);
                    }
                }
                seen.set(pair, { on: true, left, offAt: null, held });
            }
        }
        for (const k of seen.keys()) if (!kept.has(k)) seen.delete(k);
        return { fires, ccLive, expected };
    }
    return { step, reset: () => { seen.clear(); lastNow = -Infinity; } };
}
