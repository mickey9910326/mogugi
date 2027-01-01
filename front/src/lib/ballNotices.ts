// Text and voice of 籠罩之神的奇蹟: as it comes, and when its time is nearly up.
import { APPEAR_FRESH_SEC, type AlertFire } from './alertRules';
import { noticeKey, noticeRuleId, noticeWords, spokenCount } from './ccNotices';
import { ballSecs } from './lightningBall';
import type { CcItem, NoticeKind } from './overlaySections';
import type { Mechanics } from './overlayTiles';

const COUNT_LATE_SEC = 0.5;

export function createBallNotices() {
    /** The seconds left at the last step, by boss; `n` tells one ball from the next, `told` is the second counted last. */
    let seen = new Map<string, { left: number; n: number; told?: number }>();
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
            const now = { left: b.left, n, told: was?.told };
            next.set(b.id, now);
            if (!item?.enabled) continue;
            const ruleId = noticeRuleId('misc', item);
            const castKey = `${ruleId}:${b.id}:${n}`;
            ccLive.add(castKey);
            const fire = (kind: NoticeKind, sec: number, o: { count?: true; bare?: boolean } = {}) => {
                const x = item.notices?.[kind];
                if (!x?.text && !x?.voice) return;
                const words = noticeWords(x, kind, false, { name: i.nameOf(b.id), cc: i.ccName, label: item.label, sec, hits: b.hits, count: o.count });
                fires.push({
                    ruleId, key: noticeKey('misc', item.id, kind), actorId: b.id, sec,
                    text: words.text, voiceText: o.bare ? spokenCount(sec) : words.voiceText, count: o.count,
                    // A file of the player's own is played once, as the countdown starts.
                    voice: x.voice && !(o.bare && x.sound), showText: x.text, loud: !!x.textLook?.loud, look: x.textLook, sound: x.sound, castKey,
                });
            };
            const full = ballSecs(b.total), at = item.warnSec;
            if (!was) {
                if (b.left > full - APPEAR_FRESH_SEC) fire('appear', full);
            } else if (item.count) {
                const sec = Math.ceil(b.left);
                // Only as the second begins: one seen late waits for the next.
                if (b.hits > 0 && sec >= 1 && sec <= at && sec !== was.told && sec - b.left < COUNT_LATE_SEC) {
                    fire('warn', sec, { count: true, bare: was.told !== undefined });
                    now.told = sec;
                }
            } else if (was.left > at && b.left <= at && b.hits > 0) fire('warn', at - b.left > 1 ? Math.ceil(b.left) : at);
        }
        seen = next;
        return { fires, ccLive };
    }
    return { step };
}
