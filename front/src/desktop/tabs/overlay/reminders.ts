// Every reminder as one row of 文字提醒 or 語音提醒, whatever page it is set up on.
import { ruleSentence } from '@/lib/alertRules';
import { heardParts, noticeKey, NOTICE_SECTIONS, noticeSentence, noticeTemplate, readyKey, sampleValues, skillOfKey } from '@/lib/ccNotices';
import { readySentence, readyTemplate } from '@/lib/cooldownReady';
import { COMPONENT_NAMES } from '@/lib/overlayComponents';
import {
    BALL_ITEM, emptyNotice, FAITH_ITEM, noticeKindsOf, SAFE_ROOM_ITEM, warnPoints, type CcItem, type CcNotice, type CcSectionId, type IconRef, type NoticeKind, type TextLook,
} from '@/lib/overlaySections';
import type { OverlaySettings } from '@/lib/overlaySettings';
import { partsText, type Part, type Token } from '@/lib/sentence';
import { defaultSentence, ruleTokens } from './ruleEdit';

export type Way = 'text' | 'voice';
/** The row that says who the 安全屋 comes to. */
export const ROOM_NAME = 'roomName';

export interface Reminder {
    /** The sound target of the reminder, or ROOM_NAME. */
    key: string;
    icon: IconRef;
    name: string;
    when: string;
    on: boolean;
    /** The item or the rule itself is on. */
    live: boolean;
    /** The player's own words; `hint` is said without. */
    message: string;
    hint: string;
    /** The words are fixed. */
    fixed: boolean;
    /** What it says, with made-up values. */
    parts: Part[];
    sample: string;
    /** What can be put into its words, and whose name it is. */
    tokens: readonly Token[];
    boss: boolean;
    look: TextLook;
    sound: string;
    /** Where it is set up. */
    page: CcSectionId | 'cooldown' | 'rules';
    item: string;
}

export interface ReminderNames { ccNameOf: (id: number) => string; itemNameOf: (sec: CcSectionId, it: CcItem) => string; skillNameOf: (id: number) => string; player: string; bossName: string }

const KIND_NAMES: Record<NoticeKind, string> = { appear: '出現', warn: '到期', gone: '失效' };
const noticeTextParts: typeof heardParts = (...a) => noticeSentence('text', ...a);
const secs = (list: number[]) => `剩 ${list.join('、')} 秒`;

/** `kept`: rows to list although they are off, so that one just turned off can be turned on again. */
export function reminderRows(s: OverlaySettings, way: Way, n: ReminderNames, kept: ReadonlySet<string> = new Set()): Reminder[] {
    const out: Reminder[] = [];
    const add = (x: Omit<Reminder, 'sample'>) => {
        const r = { ...x, sample: partsText(x.parts) };
        if (r.on || r.message || (way === 'voice' && r.sound) || kept.has(r.key) || r.page === 'rules') out.push(r);
    };
    const spoken = way === 'voice';
    for (const sec of NOTICE_SECTIONS) for (const it of s[sec].items) {
        const name = n.itemNameOf(sec, it);
        const party = sec === 'ccParty';
        const boss = sec === 'ccBoss';
        const base = { icon: it.icon, name, live: it.enabled && !(sec === 'ccSelf' && s.ccParty.withSelf), fixed: false, page: sec, item: String(it.id), boss };
        for (const kind of noticeKindsOf(sec, it.id)) {
            const x = { ...emptyNotice(), ...it.notices?.[kind] };
            add({
                ...base, key: noticeKey(sec, it.id, kind), when: `${COMPONENT_NAMES[sec]}・${kind === 'warn' ? secs(warnPoints(it)) + (it.count ? '起倒數' : '') : KIND_NAMES[kind]}`,
                on: x[way], message: spoken ? x.voiceMessage : x.textMessage, hint: noticeTemplate(way, kind, party, it.id === BALL_ITEM && (it.count ? 'count' : 'once')),
                parts: (spoken ? heardParts : noticeTextParts)(x, kind, party, { name: boss ? n.bossName : n.player, cc: name, label: it.label, ...sampleValues(it, kind) }),
                tokens: it.id === BALL_ITEM ? ['秒', '次數'] : kind === 'warn' ? ['名字', 'CC', '秒'] : ['名字', 'CC'], look: x.textLook ?? {}, sound: x.sound,
            });
        }
        if (!spoken || sec !== 'misc' || (it.id !== SAFE_ROOM_ITEM && it.id !== FAITH_ITEM)) continue;
        const room = it.id === SAFE_ROOM_ITEM;
        const m = s.mechanics[room ? 'safeRoom' : 'faith'];
        const words = `${room ? '安全屋' : '信念'} ${m.lead} 秒`;
        // 安全屋 speaks even while its tile is off.
        const own = { ...base, live: room || it.enabled, message: '', fixed: true, look: {}, tokens: [] };
        add({ ...own, key: room ? 'safeRoom' : 'faith', when: `${COMPONENT_NAMES.misc}・${room ? '剩' : '觸發前'} ${m.lead} 秒`, on: m.voice, hint: words, parts: [{ text: words, filled: false }], sound: m.sound });
        if (room) {
            add({ ...own, key: ROOM_NAME, when: `${COMPONENT_NAMES.misc}・被指定的玩家`, on: s.mechanics.safeRoom.sayName, hint: '念出玩家名稱', parts: [{ text: n.player, filled: true }], sound: '' });
        }
    }
    for (const it of s.cooldown.items) {
        const x = { ...emptyNotice(), ...it.ready };
        const name = n.skillNameOf(it.skillId);
        const mate = it.who !== 'self';
        add({
            key: readyKey(it.skillId), icon: { kind: 'skill', id: it.skillId }, name, when: '技能冷卻・好了', on: x[way], live: it.enabled,
            message: spoken ? x.voiceMessage : x.textMessage, hint: readyTemplate(mate), fixed: false, parts: readySentence(way, x, mate, n.player, name), tokens: ['名字', '技能'], boss: false,
            look: x.textLook ?? {}, sound: x.sound, page: 'cooldown', item: String(it.skillId),
        });
    }
    for (const r of s.rules) {
        const boss = r.target === 'boss';
        const cc = n.ccNameOf(r.ccId);
        const text = r.textMessage || defaultSentence(r);
        add({
            key: r.id, icon: { kind: 'cc', id: r.ccId }, name: r.kind === 'periodic' ? '定時檢查' : cc, live: r.enabled,
            when: `進階提醒・${r.kind === 'countdown' ? secs(r.times) : r.kind === 'appear' ? '出現' : `每 ${r.every} 秒`}`,
            on: r[way], message: spoken ? r.voiceMessage : r.textMessage, fixed: false,
            hint: spoken ? (boss ? text.replaceAll('{名字}', '目標') : text) : defaultSentence(r),
            parts: ruleSentence(way, r, { sec: r.times[0] ?? 0, name: boss ? n.bossName : n.player, cc }), tokens: ruleTokens(r), boss,
            look: { ...r.textLook, keep: r.textKeep, ...(r.loud ? { loud: true as const } : {}) }, sound: r.sound, page: 'rules', item: r.id,
        });
    }
    return out;
}

export type ReminderChange = { on: boolean } | { message: string } | { look: TextLook };

/** One control of an item's reminder; the look keeps what it does not name. */
function patched(old: CcNotice | undefined, way: Way, c: ReminderChange): CcNotice {
    const n = { ...emptyNotice(), ...old };
    if ('on' in c) return { ...n, [way]: c.on };
    if ('message' in c) return { ...n, [way === 'voice' ? 'voiceMessage' : 'textMessage']: c.message };
    return { ...n, textLook: { ...n.textLook, ...c.look } };
}

/** Changes one row where it is stored. A look of undefined values follows the panel again. */
export function patchReminder(s: OverlaySettings, key: string, way: Way, c: ReminderChange): void {
    const { safeRoom, faith } = s.mechanics;
    if (key === ROOM_NAME) { if ('on' in c) safeRoom.sayName = c.on; return; }
    if (key === 'safeRoom' || key === 'faith') { if ('on' in c) (key === 'faith' ? faith : safeRoom).voice = c.on; return; }
    const [cc, section, id, kind] = key.split('/');
    const words = way === 'voice' ? 'voiceMessage' : 'textMessage';
    if (cc === 'cc' && kind) {
        const it = s[section as CcSectionId].items.find(x => x.id === Number(id));
        if (it) it.notices = { ...it.notices, [kind]: patched(it.notices?.[kind as NoticeKind], way, c) };
        return;
    }
    const skill = skillOfKey(key);
    if (skill !== null) {
        const it = s.cooldown.items.find(x => x.skillId === skill);
        if (it) it.ready = patched(it.ready, way, c);
        return;
    }
    const r = s.rules.find(x => x.id === key);
    if (!r) return;
    if ('on' in c) r[way] = c.on;
    else if ('message' in c) r[words] = c.message;
    else {
        const { keep, loud, ...own } = c.look;
        if (keep) r.textKeep = keep;
        if ('loud' in c.look) r.loud = !!loud;
        r.textLook = { ...r.textLook, ...own };
    }
}
