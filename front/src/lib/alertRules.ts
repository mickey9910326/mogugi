import type { EntityActor } from '@/eventActor';
import type { AlertKind, AlertRule } from './overlaySettings';
import { activeCondition, outlasts } from './overlayModel';
import { MUSIC_CC, TUAN_CC, type TextLook } from './overlaySections';
import { partsText, sentenceParts, type Part } from './sentence';

export interface AlertFire {
    ruleId: string;
    /** Of the reminder, where a rule id stands for several. */
    key?: string;
    actorId: string;
    sec: number;
    text: string;
    voiceText: string;
    voice: boolean;
    showText: boolean;
    loud: boolean;
    /** A smaller line below the text. */
    sub?: string;
    /** One second of a countdown: worth nothing once the next is due. */
    count?: true;
    /** Of its own; absent = the panel's. */
    look?: TextLook;
    /** The rule's own .wav; '' speaks `voiceText`. */
    sound: string;
    /** `${ruleId}:${actorId}:${DisableAt}` of the cast that fired; '' for periodic rules. */
    castKey: string;
}

export interface AlertStep {
    fires: AlertFire[];
    /** `${ruleId}:${actorId}` whose condition group holds now. */
    holding: Set<string>;
    /** `${ruleId}:${actorId}:${DisableAt}` of watched casts that are active now. */
    ccLive: Set<string>;
}

// An appear rule fires only for a cast first seen within this of its start: one first seen
// later (overlay opened, reconnect, time jump) was already running.
export const APPEAR_FRESH_SEC = 3;

export interface AlertStepInput {
    now: number;
    actors: Record<string, EntityActor>;
    ownerId: string;
    partyIds: string[];
    bossId: string;
    rules: AlertRule[];
    nameOf: (id: string) => string;
    ccNameOf: (cc: number) => string;
}

const DEFAULT_MESSAGE: Record<AlertKind, string> = {
    countdown: '{名字} {CC} 剩 {秒} 秒',
    periodic: '{名字} 條件成立',
    appear: '{名字} {CC}',
};

interface RuleValues { sec: number; name: string; cc: string }
const messageParts = (tpl: string, v: RuleValues, kind: AlertKind): Part[] => sentenceParts(
    tpl || DEFAULT_MESSAGE[kind], { 名字: v.name, CC: kind === 'periodic' ? '' : v.cc, 秒: kind === 'countdown' ? `${v.sec}` : '' },
);
export const fillMessage = (tpl: string, v: RuleValues, kind: AlertKind = 'countdown'): string => partsText(messageParts(tpl, v, kind));

type RuleWords = Pick<AlertRule, 'kind' | 'target' | 'voiceMessage' | 'textMessage'>;
/** What a rule says. Without words of its own the voice reads the text, with 目標 for the name of a boss. */
export function ruleSentence(way: 'text' | 'voice', r: RuleWords, v: RuleValues): Part[] {
    if (way === 'voice' && r.voiceMessage) return messageParts(r.voiceMessage, v, r.kind);
    return messageParts(r.textMessage, way === 'voice' && r.target === 'boss' ? { ...v, name: '目標' } : v, r.kind);
}
export const spokenWords = (r: RuleWords, v: RuleValues): string => partsText(ruleSentence('voice', r, v));

function targetIds(rule: AlertRule, i: AlertStepInput): string[] {
    switch (rule.target) {
        case 'boss': return i.bossId ? [i.bossId] : [];
        case 'self': return i.ownerId ? [i.ownerId] : [];
        case 'party': return i.partyIds.filter(id => id !== i.ownerId);
        case 'all': return i.ownerId ? [i.ownerId, ...i.partyIds.filter(id => id !== i.ownerId)] : i.partyIds;
    }
}

/** `until`: the watched cast's end. `uncovered`: judge as if 圖安 did not reach it. */
function condsHold(rule: AlertRule, actor: EntityActor, now: number, until?: number, uncovered = false): boolean {
    if (rule.conds.length === 0) return true;
    const test = (c: AlertRule['conds'][number]) => {
        // For music, "no 圖安" means it will not last as long as the music does.
        if (until !== undefined && c.mode === 'absent' && c.ccId === TUAN_CC && MUSIC_CC.includes(rule.ccId)) {
            return uncovered || !outlasts(actor.conditionMap, c.ccId, until, now);
        }
        return (activeCondition(actor.conditionMap, c.ccId, now) !== undefined) === (c.mode === 'present');
    };
    return rule.join === 'or' ? rule.conds.some(test) : rule.conds.every(test);
}

export function createAlertTracker() {
    let lastNow = -Infinity;
    const previous = new Map<string, number>();
    // Appear cast key → whether it was fresh when the tracker first saw it.
    const appearFresh = new Map<string, boolean>();
    const lastPeriodic = new Map<string, number>();
    // Cast key → thresholds passed while only 圖安 held them back.
    const covered = new Map<string, Set<number>>();

    function step(i: AlertStepInput): AlertStep {
        if (i.now < lastNow) { previous.clear(); lastPeriodic.clear(); appearFresh.clear(); covered.clear(); }
        lastNow = i.now;

        const fires: AlertFire[] = [];
        const holding = new Set<string>();
        const ccLive = new Set<string>();
        const seen = new Set<string>();
        const seenPeriodic = new Set<string>();

        for (const rule of i.rules) {
            if (!rule.enabled) continue;
            const periodic = rule.kind === 'periodic';
            const appear = rule.kind === 'appear';
            if (rule.kind === 'countdown' && rule.times.length === 0) continue;
            for (const actorId of targetIds(rule, i)) {
                const actor = i.actors[actorId];
                if (!actor) continue;
                const pairKey = `${rule.id}:${actorId}`;
                const cast = periodic ? undefined : activeCondition(actor.conditionMap, rule.ccId, i.now);
                const until = rule.kind === 'countdown' && cast && cast.DisableAt !== 0 ? cast.DisableAt : undefined;
                const condOk = condsHold(rule, actor, i.now, until);
                if (condOk) holding.add(pairKey);
                const name = i.nameOf(actorId);

                if (periodic) {
                    if (!condOk) continue;
                    seenPeriodic.add(pairKey);
                    const last = lastPeriodic.get(pairKey);
                    if (last !== undefined && i.now - last < rule.every) continue;
                    lastPeriodic.set(pairKey, i.now);
                    const text = fillMessage(rule.textMessage, { sec: 0, name, cc: '' }, 'periodic');
                    fires.push({
                        ruleId: rule.id, actorId, sec: 0, text,
                        voiceText: spokenWords(rule, { sec: 0, name, cc: '' }),
                        voice: rule.voice, showText: rule.text, loud: rule.loud, look: rule.textLook, sound: rule.sound, castKey: '',
                    });
                    continue;
                }

                if (!cast || (cast.DisableAt === 0 && !appear)) continue;

                const key = `${pairKey}:${Math.round((cast.DisableAt - (cast.Shifted ?? 0)) * 1000) / 1000}`;
                seen.add(key);
                ccLive.add(key);
                const remaining = cast.DisableAt - i.now;
                const prev = previous.get(key);
                // A renewing cast has no end yet: once it stops, every point above what is left counts as passed.
                previous.set(key, cast.Renewing ? Infinity : remaining);

                // Appear: once per cast fresh at first sight, the first tick its conditions hold.
                if (appear) {
                    if (prev !== undefined) continue;
                    if (!appearFresh.has(key)) appearFresh.set(key, i.now - cast.At <= APPEAR_FRESH_SEC);
                    if (!condOk || !appearFresh.get(key)) { previous.delete(key); continue; }
                    const cc = i.ccNameOf(rule.ccId);
                    const text = fillMessage(rule.textMessage, { sec: 0, name, cc }, 'appear');
                    fires.push({
                        ruleId: rule.id, actorId, sec: 0, text,
                        voiceText: spokenWords(rule, { sec: 0, name, cc }),
                        voice: rule.voice, showText: rule.text, loud: rule.loud, look: rule.textLook, sound: rule.sound, castKey: key,
                    });
                    continue;
                }

                if (prev === undefined || cast.Renewing) continue;

                const cc = i.ccNameOf(rule.ccId);
                for (const t of rule.times) {
                    const crossed = prev > t && t >= remaining;
                    if (!condOk) {
                        if (crossed && condsHold(rule, actor, i.now, until, true)) {
                            covered.set(key, (covered.get(key) ?? new Set()).add(t));
                        }
                        continue;
                    }
                    if (!covered.get(key)?.delete(t) && !crossed) continue;
                    // Fired late, say what is really left.
                    const sec = t - remaining > 1 ? Math.ceil(remaining) : t;
                    const text = fillMessage(rule.textMessage, { sec, name, cc });
                    fires.push({
                        ruleId: rule.id, actorId, sec: t, text,
                        voiceText: spokenWords(rule, { sec, name, cc }),
                        voice: rule.voice, showText: rule.text, loud: rule.loud, look: rule.textLook, sound: rule.sound, castKey: key,
                    });
                }
            }
        }

        for (const key of previous.keys()) if (!seen.has(key)) previous.delete(key);
        for (const key of appearFresh.keys()) if (!seen.has(key)) appearFresh.delete(key);
        for (const key of covered.keys()) if (!seen.has(key)) covered.delete(key);
        for (const key of lastPeriodic.keys()) if (!seenPeriodic.has(key)) lastPeriodic.delete(key);
        return { fires, holding, ccLive };
    }

    /** Forgets every seen cast, for a new event source. */
    function reset() { lastNow = -Infinity; previous.clear(); lastPeriodic.clear(); appearFresh.clear(); covered.clear(); }

    return { step, reset };
}
