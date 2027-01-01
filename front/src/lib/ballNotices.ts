// Text and voice of 籠罩之神的奇蹟: as it comes, and when its time is nearly up.
import { APPEAR_FRESH_SEC, type AlertFire } from './alertRules';
import { noticeKey, noticeRuleId, noticeWords, spokenCount } from './ccNotices';
import { ballSecs } from './lightningBall';
import type { CcItem, NoticeKind } from './overlaySections';
import type { Mechanics } from './overlayTiles';

const COUNT_LATE_SEC = 0.5;
/** How long before its second a sentence starts, so that the number is heard in time: with words before it, and alone. */
const LEAD_SEC = 0.7, LEAD_BARE_SEC = 0.3;

/** The second that begins now, or 0. Only as it begins: one seen late waits for the next. */
function secondBegun(left: number, at: number, last: number | undefined): number {
    const sec = Math.ceil(left);
    return sec >= 1 && sec <= at && (last === undefined || sec < last) && sec - left < COUNT_LATE_SEC ? sec : 0;
}

export function createBallNotices() {
    /** The seconds left at the last step, by boss; `n` tells one ball from the next, `told` and `said` are the seconds counted last by the text and the voice. */
    let seen = new Map<string, { left: number; n: number; told?: number; said?: number }>();
    let count = 0;

    /** `ccLive`: the balls still up, so that a text goes away with its ball. */
    function step(i: { item: CcItem | undefined; balls: Mechanics['balls']; nameOf: (id: string) => string; ccName: string }): { fires: AlertFire[]; ccLive: Set<string> } {
        const { item } = i;
        const fires: AlertFire[] = [];
        const ccLive = new Set<string>();
        const next: typeof seen = new Map();
        for (const b of i.balls) {
            const last = seen.get(b.id);
            const was = last && b.left <= last.left + 1 ? last : undefined;
            const n = was?.n ?? ++count;
            const now = { left: b.left, n, told: was?.told, said: was?.said };
            next.set(b.id, now);
            if (!item?.enabled) continue;
            const ruleId = noticeRuleId('misc', item);
            const castKey = `${ruleId}:${b.id}:${n}`;
            ccLive.add(castKey);
            const fire = (kind: NoticeKind, sec: number, o: { way?: 'text' | 'voice'; count?: true; bare?: boolean } = {}) => {
                const x = item.notices?.[kind];
                // A file of the player's own is played once, as the countdown starts.
                const showText = !!x?.text && o.way !== 'voice', voice = !!x?.voice && o.way !== 'text' && !(o.bare && x.sound);
                if (!x || (!showText && !voice)) return;
                const words = noticeWords(x, kind, false, { name: i.nameOf(b.id), cc: i.ccName, label: item.label, sec, hits: b.hits, count: o.count });
                fires.push({
                    ruleId, key: noticeKey('misc', item.id, kind), actorId: b.id, sec,
                    text: words.text, voiceText: o.bare ? spokenCount(sec) : words.voiceText, count: o.count,
                    voice, showText, loud: !!x.textLook?.loud, look: x.textLook, sound: x.sound, castKey,
                });
            };
            const full = ballSecs(b.total), at = item.warnSec;
            if (!was) {
                if (b.left > full - APPEAR_FRESH_SEC) fire('appear', full);
            } else if (b.hits > 0) {
                // The voice starts early, except with words or a file of the player's own: their number may be anywhere.
                const x = item.notices?.warn, lead = x?.voiceMessage || x?.sound ? 0 : LEAD_SEC;
                if (item.count) {
                    const text = secondBegun(b.left, at, was.told);
                    if (text) { fire('warn', text, { way: 'text', count: true }); now.told = text; }
                    const bare = was.said !== undefined, say = secondBegun(b.left - (bare ? LEAD_BARE_SEC : lead), at, was.said);
                    if (say) { fire('warn', say, { way: 'voice', count: true, bare }); now.said = say; }
                } else for (const way of ['text', 'voice'] as const) {
                    const early = way === 'voice' ? lead : 0, left = b.left - early;
                    if (was.left - early > at && left <= at) fire('warn', at - left > 1 ? Math.max(1, Math.ceil(left)) : at, { way });
                }
            }
        }
        seen = next;
        return { fires, ccLive };
    }
    return { step };
}
