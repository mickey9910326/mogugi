// Text and voice when a tracked cooldown ends.
import type { AlertFire } from './alertRules';
import { readyKey } from './ccNotices';
import { cooldownShown } from './overlayTiles';
import type { CcNotice, CooldownItem, CooldownSection } from './overlaySections';
import { partsText, sentenceParts, type Part } from './sentence';
import type { CooldownRowVM } from './skillCooldown';

export const readyOn = (it: CooldownItem): boolean => !!(it.ready?.text || it.ready?.voice);

/** The sentence used while the player has written none. */
export const readyTemplate = (mate: boolean): string => `${mate ? '{名字} ' : ''}{技能} 好了`;
export const readySentence = (way: 'text' | 'voice', n: CcNotice, mate: boolean, name: string, skill: string): Part[] =>
    sentenceParts((way === 'text' ? n.textMessage : n.voiceMessage) || readyTemplate(mate), { 名字: name, CC: skill, 技能: skill, 秒: '0' });
export const readyWords = (n: CcNotice, mate: boolean, name: string, skill: string) => ({
    text: partsText(readySentence('text', n, mate, name, skill)), voiceText: partsText(readySentence('voice', n, mate, name, skill)),
});

export function createCooldownReady() {
    /** The uses still cooling at the last step. */
    let cooling = new Set<string>();

    /** `ccLive`: what is ready now, so that a text goes away once the skill is used again. */
    function step(i: {
        sec: CooldownSection; rows: CooldownRowVM[]; ownerId: string; partyIds: string[]; ownArcana: number | null; nameOf: (skillId: number) => string;
    }): { fires: AlertFire[]; ccLive: Set<string> } {
        const fires: AlertFire[] = [];
        const ccLive = new Set<string>();
        const next = new Set<string>();
        for (const it of i.sec.items) {
            if (!it.ready || !readyOn(it)) continue;
            for (const r of i.rows) {
                const use = r.skills.find(s => s.skillId === it.skillId);
                if (!use || !cooldownShown(it, r, i)) continue;
                const ruleId = readyKey(it.skillId);
                const castKey = `${ruleId}:${r.id}`;
                if (use.remaining > 0) { next.add(castKey); continue; }
                ccLive.add(castKey);
                if (!cooling.has(castKey)) continue;
                const { ready: n } = it;
                fires.push({
                    ruleId, actorId: r.id, sec: 0, ...readyWords(n, r.id !== i.ownerId, r.name, i.nameOf(it.skillId)),
                    voice: n.voice, showText: n.text, loud: !!n.textLook?.loud, look: n.textLook, sound: n.sound, castKey,
                });
            }
        }
        cooling = next;
        return { fires, ccLive };
    }
    return { step, reset: () => { cooling = new Set(); } };
}
