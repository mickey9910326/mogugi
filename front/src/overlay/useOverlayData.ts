import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import type { DamageCollectorBase, GroupedDamageCollector } from '@/actionCollector';
import { ActorManager, type EntityActor } from '@/eventActor';
import { createBackendSession } from '@/lib/backendSession';
import { createAlertTracker, type AlertFire, type AlertStep } from '@/lib/alertRules';
import { buildPlayerRows } from '@/lib/battleStats';
import { isShown, type MemberKey } from '@/lib/memberFilter';
import { currentParty, partyDuring } from '@/lib/partyRoster';
import { emitDesktop, onDesktopEvent } from '@/lib/desktopBridge';
import { createArcanaTracker } from '@/lib/arcana';
import { awakeningGiven, castingNow } from '@/lib/castLive';
import { createCcNotices, noticeRules, NOTICE_SECTIONS } from '@/lib/ccNotices';
import { createPartyNotices } from '@/lib/partyNotices';
import { createCooldownReady } from '@/lib/cooldownReady';
import { createFieldMarks, EMPTY_FIELD, type FieldView, type OrbLife } from '@/lib/fieldMarks';
import { createBallNotices } from '@/lib/ballNotices';
import { createLightningBalls } from '@/lib/lightningBall';
import { createRocksSoon, ROCK_BOSS } from '@/lib/rocksSoon';
import { createSafeRoom, SAFE_ROOM_BOSS, SAFE_ROOM_RACE, type SafeRoomActor } from '@/lib/safeRoom';
import { ARCANA_BY_SKILL } from '@/lib/arcanaTable';
import { activeCondition, buildDpsOverlay, resolveOverlayTarget, type DpsOverlayVM } from '@/lib/overlayModel';
import { layoutOf } from '@/lib/overlayComponents';
import { isOverlayState, OV, type OverlayState } from '@/lib/overlayProtocol';
import { loadOverlaySettings, normalizeOverlaySettings, type AlertRule, type OverlaySettings } from '@/lib/overlaySettings';
import { BALL_ITEM, CC_SECTION_IDS, type CcItem, type CcSectionId, type SectionId, type TextLook } from '@/lib/overlaySections';
import { addBurstTones, addCastingTiles, addMechanicTiles, buildCcTiles, buildCooldownTiles, NO_MECHANICS, type Holder, type Mechanics, type TileVM } from '@/lib/overlayTiles';
import { wsUrl } from '@/lib/runtimeEnv';
import { createCooldownTracker, type CooldownRowVM } from '@/lib/skillCooldown';
import { isKilled, titleBoss } from '@/lib/targets';
import { warcryConditions, withConditions } from '@/lib/warcryLive';
import { createFaithAlarm, gaugeNow, secondsToFull, TUAIRIM_CC, TUAIRIM_GAIN_CC, type Gauge } from '@/lib/tuairim';
import { ccName, prettyEntityName, stripRaceSuffix } from '@/lib/util';
import { actorManager, condNameMap, dcManager, isBossRace, ownerCharacterName, raceNameMap, skillNameMap, tuairim } from '@/store';
import { itemEnabled, itemName } from './sectionView';
import { createSpeechQueue } from './speechQueue';
import { createVoiceClips, voiceTexts } from './voiceClips';

const TICK_MS = 250;
const FAST_TICK_MS = 100;
const DPS_MS = 500;

export interface OverlayData {
    settings: Ref<OverlaySettings>;
    state: Ref<OverlayState | null>;
    dps: Ref<DpsOverlayVM>;
    /** Per section: tiles by item key, settings order, shown items only. */
    tiles: Ref<SectionTiles>;
    /** A boss is present and not down. */
    bossAlive: Ref<boolean>;
    /** A boss is present, alive or dead. */
    bossPresent: Ref<boolean>;
    inDungeon: Ref<boolean>;
    alerts: Ref<AlertItem[]>;
    /** Mechanic objects on the clock face. */
    field: Ref<FieldView>;
    /** The backend replays a file: the overlay shows and tracks nothing. */
    replaying: Readonly<Ref<boolean>>;
}

export type SectionTiles = Record<SectionId, Map<string, TileVM[]>>;

export const emptyTiles = (): SectionTiles => ({
    ccBoss: new Map(), ccSelf: new Map(), ccParty: new Map(), burst: new Map(), misc: new Map(), cooldown: new Map(),
});

/** Not killed, not at 0 life, and not flagged dead by the latest death toggle. */
export function isAlive(a: EntityActor): boolean {
    if (isKilled(a)) return false;
    const life = a.lifeAt(null);
    if (life !== undefined && life <= 0) return false;
    return !a.deathHistory.at(-1)?.Dead;
}

export interface AlertItem {
    key: number;
    text: string;
    /** A smaller line below. */
    sub?: string;
    at: number;
    ruleId: string;
    actorId: string;
    castKey: string;
    expireAt: number;
    loud?: boolean;
    look?: TextLook;
}

/**
 * Next list of text alerts: drops those whose time is up or whose rule's dismiss reasons apply,
 * drops older ones a new fire replaces, then appends the new ones. Returns `items` itself when unchanged.
 */
export function applyAlerts(o: {
    items: AlertItem[];
    fires: AlertFire[];
    rules: AlertRule[];
    step: Pick<AlertStep, 'holding' | 'ccLive'>;
    nowMs: number;
    nextKey: () => number;
}): AlertItem[] {
    const ruleOf = new Map(o.rules.map(r => [r.id, r]));
    const added = o.fires.filter(f => f.showText);
    const replacing = new Set(added
        .filter(f => ruleOf.get(f.ruleId)?.dismiss.replaced)
        .map(f => `${f.ruleId}:${f.actorId}`));
    const kept = o.items.filter(a => {
        if (o.nowMs >= a.expireAt) return false;
        const pair = `${a.ruleId}:${a.actorId}`;
        if (replacing.has(pair)) return false;
        const rule = ruleOf.get(a.ruleId);
        if (!rule) return true;
        if (rule.dismiss.condFails && rule.conds.length > 0 && !o.step.holding.has(pair)) return false;
        if (rule.dismiss.ccEnds && rule.kind !== 'periodic' && !o.step.ccLive.has(a.castKey)) return false;
        return true;
    });
    if (added.length === 0 && kept.length === o.items.length) return o.items;
    return [...kept, ...added.map(f => ({
        key: o.nextKey(), text: f.text, at: o.nowMs, ruleId: f.ruleId, actorId: f.actorId, castKey: f.castKey, loud: f.loud, look: f.look, sub: f.sub,
        expireAt: o.nowMs + (f.look?.keep ?? ruleOf.get(f.ruleId)?.textKeep ?? 5) * 1000,
    }))];
}

/** One fire per rule and actor; after a time jump the earliest threshold (lowest sec) wins. */
export function dedupeFires(fires: AlertFire[]): AlertFire[] {
    const best = new Map<string, AlertFire>();
    for (const f of fires) {
        const k = `${f.ruleId}:${f.actorId}`;
        const cur = best.get(k);
        if (!cur || f.sec < cur.sec) best.set(k, f);
    }
    return [...best.values()];
}

const ROOM_START_SEC = 30;
const BALL_RULE = `cc:misc:${BALL_ITEM}`;

export function useOverlayData(): OverlayData {
    const settings = ref(loadOverlaySettings());
    const state = ref<OverlayState | null>(null);
    const dps = ref<DpsOverlayVM>({ boss: null, fightSec: null, partyDps: 0, rows: [] });
    const tiles = ref<SectionTiles>(emptyTiles());
    const bossAlive = ref(false);
    const bossPresent = ref(false);
    const alerts = ref<AlertItem[]>([]);
    const tracker = createAlertTracker();
    const notices = createCcNotices();
    const grouped = createPartyNotices();
    const cooldowns = createCooldownTracker();
    const ready = createCooldownReady();
    let cooling: CooldownRowVM[] = [];
    const arcana = createArcanaTracker(ARCANA_BY_SKILL);
    const clips = createVoiceClips();
    const speech = createSpeechQueue(globalThis.speechSynthesis ?? null, Date.now, clips.of);
    const field = ref<FieldView>(EMPTY_FIELD);
    const safeRoom = createSafeRoom();
    const faithAlarm = createFaithAlarm();
    const fieldMarks = createFieldMarks();
    const rocksSoon = createRocksSoon();
    const balls = createLightningBalls();
    const ballNotices = createBallNotices();
    let fieldSig = JSON.stringify(EMPTY_FIELD);
    let wasInDungeon = false;
    /** When a dungeon was last left: a boss from before that is over. */
    let leftAt = -Infinity;
    let alertKey = 0;
    // As of the last tick, of the latest boss whatever the main window has selected.
    let bossDead = false, fighting = false, ballsUp = false;
    // null until the main window announces; '' means all targets.
    let announced: string | null = null;

    // Current battle and overlay-relevant events only; older battles are evicted at each boundary.
    const session = createBackendSession({
        url: wsUrl() + '?history=current&scope=overlay',
        history: true,
        onBattleBoundary: (at, present) => { actorManager.value.evictBefore(at, present); dcManager.value.evictBefore(at); },
        onSourceReset: () => {
            skipAll(); // actor cast lists outlive clear(): the old source's must never be counted
            tracker.reset(); notices.reset(); grouped.reset(); cooldowns.reset(); ready.reset(); arcana.reset(); alerts.value = []; speech.cancel();
            safeRoom.reset(); faithAlarm.reset(); resetMarks();
        },
    });
    function skipAll() {
        const map = actorManager.value.entityMap;
        cooldowns.skip(map);
        arcana.skip(Object.values(map));
    }
    const replaying = computed(() => session.source.value?.Mode === 'replay');
    const collectors: Record<string, DamageCollectorBase> = {};
    const dcOf = (attackerId: string) => (collectors[attackerId] ??= dcManager.value.getGroupedDamageCollector(
        v => v.Id == attackerId, v => v.TargetId)) as GroupedDamageCollector;
    const targetDC = () => (collectors['*target'] ??= dcManager.value.getGroupedDamageCollector(
        () => true, v => v.TargetId)) as GroupedDamageCollector;

    const nameOf = (aid: string) => {
        const a = actorManager.value.entityMap[aid];
        return prettyEntityName(a, raceNameMap) ?? a?.name ?? aid;
    };

    // The boss line shows the race name alone: no race id, no entity id suffix.
    const bossName = (a: EntityActor) => {
        const race = raceNameMap.value[a.raceId];
        return race ? stripRaceSuffix(a.raceId, race) : 'BOSS';
    };

    // Only live data is shown, so the wall clock is the time.
    const nowSec = () => Date.now() / 1000;

    const targetId = () => resolveOverlayTarget({
        announced, actors: actorManager.value.entityMap, isBoss: isBossRace,
    });

    // Roster name from the newest snapshot listing the id (a member who left still resolves); self by character name.
    function hiddenIn(id: string, key: MemberKey): boolean {
        if (settings.value.members.length === 0) return false;
        const am = actorManager.value;
        let name: string | undefined;
        if (id === am.ownerEntityId) name = ownerCharacterName.value || undefined;
        else for (let i = am.partyHistory.length - 1; i >= 0 && name === undefined; i--) {
            name = am.partyHistory[i].Members.find(m => m.Id === id)?.Name;
        }
        return !isShown(settings.value.members, name, key);
    }

    function pcRows(tid: string) {
        const am = actorManager.value;
        // Self plus anyone on the roster since the battle began; no roster reported yet = every PC.
        const members = partyDuring(am.partyHistory, -Infinity, Infinity);
        const actors = Object.values(am.entityMap).filter(a => a.isPC
            && (!members || a.id === am.ownerEntityId || members.has(a.id)) && !hiddenIn(a.id, 'all'));
        return buildPlayerRows({
            actors, byAttacker: aid => dcOf(aid).damages, targetId: tid, minAt: null, maxAt: null,
            preaggregated: aid => {
                const dc = dcOf(aid);
                return tid
                    ? { damages: dc.groupedDamages[tid] ?? [], total: dc.groupedTotalDamages[tid] ?? 0 }
                    : { damages: dc.damages, total: dc.totalDamage };
            },
        });
    }

    // The target when it is a boss, else the latest boss.
    function bossActor(tid: string): EntityActor | null {
        const sel = tid ? actorManager.value.entityMap[tid] ?? null : null;
        return titleBoss({ selected: sel, actors: actorManager.value.entityMap, isBoss: isBossRace });
    }

    // The party roster: out-of-view members stay, players outside it never count; no party = none.
    function partyIds(): string[] {
        return [...(currentParty(actorManager.value.partyHistory) ?? [])];
    }

    // Skip the assignment when what is shown is unchanged, so an idle overlay does not re-render.
    let dpsSig = '';
    let tileSig = '';
    // The mask moves every tick; two decimals are enough for the sweep.
    const sigOf = (t: SectionTiles) => JSON.stringify(Object.entries(t).map(([s, m]) => [s, [...m].map(([k, list]) =>
        [k, list.map(x => [x.holderId, x.label, x.icon.id, x.sec, x.state, x.hl, x.faint, Math.round(x.mask * 100), x.isSelf, x.tone, x.dim])])]));

    function computeDps() {
        const tid = targetId();
        const b = bossActor(tid);
        const next = buildDpsOverlay({
            rows: pcRows(tid),
            ownerId: actorManager.value.ownerEntityId,
            nameOf,
            boss: b && {
                name: bossName(b),
                maxLife: b.maxLife ?? 0,
                life: b.lifeAt(null),
                dealt: targetDC().groupedTotalDamages[b.id] ?? b.totalTakeDamage,
            },
        });
        const sig = JSON.stringify(next);
        if (sig === dpsSig) return;
        dpsSig = sig;
        dps.value = next;
    }

    function computeCc() {
        const b = bossActor(targetId());
        const now = nowSec();
        const am = actorManager.value;
        const real = am.entityMap;
        const ownerId = am.ownerEntityId;
        // 戰吼 has no CC of its own; it is built from the song's pulse lists.
        const actors = withConditions(real, warcryConditions(am.bardsongPulses, am.bardsongEvents, ownerId, now));
        const party = partyIds();
        const step = tracker.step({
            now, actors, ownerId, partyIds: party, bossId: b?.id ?? '', rules: settings.value.rules,
            nameOf, ccNameOf: id => ccName(condNameMap.value, id),
        });
        arcana.observe(Object.values(real));
        const alive = !!b && isAlive(b);
        if (bossAlive.value !== alive) bossAlive.value = alive;
        if (bossPresent.value !== !!b) bossPresent.value = !!b;
        const latest = titleBoss({ selected: null, actors: real, isBoss: isBossRace });
        bossDead = !!latest && !inFight(latest);
        fighting = !!latest && !bossDead;
        const dungeon = session.inDungeon.value;
        const mechanics = computeMechanics(now);
        ballsUp = mechanics.balls.some(x => x.hits > 0);
        const holders = holdersOf(ownerId, party, alive ? b : null);
        const next = buildTiles({ now, actors, ownerId, party, boss: alive ? b : null, mechanics, holders });
        const sig = sigOf(next);
        if (sig !== tileSig) { tileSig = sig; tiles.value = next; }
        if (am.currentOnly) dropRead(real);

        // Filtered after the tracker has stepped, so nothing held back here is caught up later.
        const each = notices.step({
            now, actors, ownArcana: arcana.of(ownerId), arcanaOf: arcana.of, nameOf: it => itemName('ccSelf', String(it.id), it),
            sections: (dungeon ? NOTICE_SECTIONS : []).map(id => ({ id, sec: settings.value[id], holders: holders[id] })),
        });
        const told = grouped.step({
            ...each, now, fires: each.fires.filter(f => !hiddenIn(f.actorId, 'all')), ownerId, partySize: new Set([ownerId, ...party]).size,
        });
        const done = ready.step({
            sec: settings.value.cooldown, rows: cooling, ownerId, partyIds: party, ownArcana: arcana.of(ownerId), nameOf: id => skillNameMap.value[id] ?? `技能 ${id}`,
        });
        const ballItem = settings.value.misc.items.find(i => i.id === BALL_ITEM);
        const ball = ballNotices.step({ item: ballItem, balls: mechanics.balls, nameOf, ccName: ballItem ? itemName('misc', String(BALL_ITEM), ballItem) : '' });
        const fires = [
            ...dedupeFires(step.fires).filter(f => inPlay(f)), ...(dungeon && !bossDead ? [...told.fires, ...done.fires, ...ball.fires] : []),
        ];
        announce(fires.filter(f => !hiddenIn(f.actorId, 'all')), { ...step, ccLive: new Set([...step.ccLive, ...told.ccLive, ...done.ccLive, ...ball.ccLive]) });
    }

    const roomOver = () => !session.inDungeon.value || bossDead;

    /** Whether a reminder waiting to be spoken has come to nothing. */
    function isOver(f: AlertFire): boolean {
        if (settings.value.rules.some(r => r.id === f.ruleId)) return !inPlay(f);
        return roomOver() || (f.ruleId.startsWith(BALL_RULE) && !ballsUp);
    }

    /** Whose CCs each section shows. */
    function holdersOf(ownerId: string, party: string[], boss: EntityActor | null): Record<CcSectionId, Holder[]> {
        const holder = (id: string): Holder => ({ id, name: nameOf(id), isSelf: id === ownerId });
        const self = ownerId ? [holder(ownerId)] : [];
        const { withSelf } = settings.value.ccParty;
        const mates = party.filter(id => id !== ownerId);
        return {
            ccBoss: boss ? [holder(boss.id)] : [],
            ccSelf: withSelf ? [] : self,
            ccParty: (withSelf && ownerId ? [ownerId, ...mates] : mates).filter(id => !hiddenIn(id, 'ccParty')).map(holder),
            burst: self,
            misc: self,
        };
    }

    /** The speed and volume of one reminder, where they are its own. */
    const ownVoice = (key: string) => settings.value.voice.own?.[key];

    function setField(view: FieldView) {
        const sig = JSON.stringify(view);
        if (sig !== fieldSig) { fieldSig = sig; field.value = view; }
    }

    // Undefined = no entity; null = dead or out of view.
    function orbLife(id: string): OrbLife {
        const a = actorManager.value.entityMap[id];
        if (!a) return undefined;
        return a.goneAt !== null || !isAlive(a) ? null : { life: a.lifeAt(null), max: a.maxLife };
    }

    /** A failed try takes the boss away without a death. */
    const inFight = (a: EntityActor) => isAlive(a) && a.goneAt === null && (a.appearAt ?? 0) >= leftAt;

    function resetMarks() { fieldMarks.reset(); rocksSoon.reset(); balls.reset(); }

    function fieldView(now: number): FieldView {
        const boss = titleBoss({ selected: null, actors: actorManager.value.entityMap, isBoss: isBossRace });
        if (boss && !isAlive(boss)) fieldMarks.reset();
        const view = fieldMarks.view(now, orbLife);
        const life = boss?.lifeAt(null);
        const near = boss?.raceId === ROCK_BOSS && inFight(boss) && life !== undefined && boss.maxLife
            ? { id: boss.id, pct: life / boss.maxLife * 100 } : null;
        const soon = rocksSoon.step(near, view.rocks.length > 0, now * 1000);
        return soon ? { ...view, soon } : view;
    }

    function computeMechanics(now: number): Mechanics {
        const am = actorManager.value;
        for (const e of am.fieldMarks.splice(0)) {
            if (e.Kind === 'room') roomPicked(e.Id, (e.Ms ?? e.At * 1000) / 1000, now);
            else if (e.State === 'soon') rocksSoon.rumble(e.Id, e.Ms ?? e.At * 1000);
            else fieldMarks.apply(e);
        }
        am.balls.splice(0).forEach(balls.apply);
        const dungeon = session.inDungeon.value;
        // Leaving drops the marks, so a quick return does not bring them back.
        if (!dungeon && wasInDungeon) { resetMarks(); leftAt = Math.floor(now); }
        wasInDungeon = dungeon;
        setField(dungeon ? fieldView(now) : EMPTY_FIELD);
        if (!dungeon) { safeRoom.reset(); return { ...NO_MECHANICS, faith: faithNow(now, dungeon) }; }
        return { safeRoom: safeRoomNow(now), faith: faithNow(now, dungeon), balls: balls.rows(now * 1000, id => orbLife(id) === null) };
    }

    const gainsFaith = (owner: EntityActor | undefined, now: number) => !!owner && !!activeCondition(owner.conditionMap, TUAIRIM_GAIN_CC, now);

    /** Only the local character's 信念值 is sent. */
    function faithNow(now: number, dungeon: boolean): Mechanics['faith'] {
        const am = actorManager.value;
        const id = am.ownerEntityId;
        const cfg = settings.value.mechanics.faith;
        if (!id || !(dungeon || cfg.outside)) return null;
        const owner = am.entityMap[id];
        const gaining = gainsFaith(owner, now);
        const gauge = tuairim.value && gaugeNow(tuairim.value, now, gaining);
        const active = !!owner && !!activeCondition(owner.conditionMap, TUAIRIM_CC, now);
        if (gauge && !active) {
            const left = secondsToFull(gauge);
            const over = () => session.inDungeon.value && bossDead;
            const on = cfg.voice && !over() && !settings.value.voice.muted && itemEnabled(settings.value, 'misc', String(TUAIRIM_CC));
            if (faithAlarm.step(left, cfg.lead, gaining) && on) speech.say(`信念 ${Math.ceil(left)} 秒`, settings.value.voice, { sound: cfg.sound, own: ownVoice('faith'), over });
        }
        return { holder: { id, name: nameOf(id), isSelf: true }, gauge, active };
    }

    /** The name of a player, also one seen only on the party list; '' when unknown. */
    function playerName(id: string): string {
        const am = actorManager.value;
        if (am.entityMap[id]?.isPC) return nameOf(id);
        for (let i = am.partyHistory.length - 1; i >= 0; i--) {
            const m = am.partyHistory[i].Members.find(x => x.Id === id);
            if (m) return m.Name;
        }
        return id === am.ownerEntityId ? ownerCharacterName.value : '';
    }

    function roomPicked(id: string, at: number, now: number) {
        // Other fights put the same effect on players.
        if (!Object.values(actorManager.value.entityMap).some(a => a.raceId === SAFE_ROOM_BOSS && inFight(a))) return;
        safeRoom.pick(id, at);
        const { voice, mechanics } = settings.value;
        const name = playerName(id);
        // Events replayed on connecting are old.
        if (!name || now - at > 3 || !session.inDungeon.value || !mechanics.safeRoom.sayName || voice.muted) return;
        speech.say(name, voice, { first: true, own: ownVoice('roomName'), over: roomOver });
    }

    /** Speaks by its own setting, whether or not the 雜項 item is on. */
    function safeRoomNow(now: number): Mechanics['safeRoom'] {
        const am = actorManager.value;
        const cfg = settings.value.mechanics.safeRoom;
        const actors: SafeRoomActor[] = [];
        for (const a of Object.values(am.entityMap)) {
            if (a.raceId !== SAFE_ROOM_BOSS && a.raceId !== SAFE_ROOM_RACE) continue;
            actors.push({ id: a.id, raceId: a.raceId, appearAt: a.appearAt, life: a.lifeAt(null), maxLife: a.maxLife, alive: inFight(a) });
        }
        const next = safeRoom.step(actors, now, cfg.lead);
        if (!next) return null;
        if (next.speak && cfg.voice && !settings.value.voice.muted) {
            speech.say(`安全屋 ${Math.round(next.remaining)} 秒`, settings.value.voice, { first: true, sound: cfg.sound, own: ownVoice('safeRoom'), over: roomOver });
        }
        const id = safeRoom.target(actors, now);
        return {
            bossId: next.bossId, left: Math.max(0, next.remaining),
            ...(id ? { target: { isSelf: id === am.ownerEntityId } } : {}),
        };
    }

    // In a dungeon a dead boss ends all reminders until the next one appears.
    function inPlay(f: AlertFire): boolean {
        const rule = settings.value.rules.find(r => r.id === f.ruleId);
        if (!rule) return true;
        if (!session.inDungeon.value) return !rule.dungeonOnly && !(rule.target === 'boss' && bossDead);
        return !bossDead;
    }

    // Both trackers note what they read; a summon's uses wait for its owner to be known.
    function dropRead(actors: Record<string, EntityActor>) {
        for (const a of Object.values(actors)) {
            if (a.casts.length || a.skillUses.length) a.dropRead(!ActorManager.isSummonRace(a.raceId) || !!actors[a.ownerId]?.isPC);
        }
    }

    function buildTiles(o: {
        now: number; actors: Record<string, EntityActor>; ownerId: string; party: string[]; boss: EntityActor | null; mechanics: Mechanics;
        holders: Record<CcSectionId, Holder[]>;
    }): SectionTiles {
        const s = settings.value;
        const own = arcana.of(o.ownerId);
        const holder = (id: string): Holder => ({ id, name: nameOf(id), isSelf: id === o.ownerId });
        const { holders } = o;
        const owner = o.actors[o.ownerId];
        const reading = tuairim.value;
        const gauge = (id: string): Gauge | null => id === o.ownerId && reading
            ? gaugeNow(reading, o.now, gainsFaith(owner, o.now))
            : null;
        const dungeon = session.inDungeon.value;
        const judge = { ccBoss: !!o.boss, ccSelf: dungeon, ccParty: dungeon, burst: false, misc: false };
        const given = awakeningGiven(actorManager.value.castStarts, o.actors, { ownerId: o.ownerId, party: o.party, now: o.now });
        const burstActors = given ? withConditions(o.actors, new Map([[o.ownerId, given]])) : o.actors;
        const out = emptyTiles();
        for (const id of CC_SECTION_IDS) {
            // 崩壞的波動 sits on the boss, unlike the other burst items.
            const itemHolders = id === 'burst' ? (item: CcItem) => item.id === 803 ? holders.ccBoss : undefined : undefined;
            out[id] = buildCcTiles(s[id], { holders: holders[id], holdersOf: itemHolders, actors: id === 'burst' ? burstActors : o.actors, now: o.now, ownArcana: own, judgeGone: judge[id], arcanaOf: arcana.of, gauge, tenths: s.general.tenths });
        }
        addMechanicTiles(out.misc, s.misc.items, o.mechanics, nameOf, s.general.tenths, s.general.gone);
        const am = actorManager.value;
        if (am.castStarts.length) {
            const casting = castingNow(am.castStarts, am.bardsongPulses, { ownerId: o.ownerId, party: o.party, now: Date.now() });
            casting.songs = casting.songs.filter(x => !hiddenIn(x.id, 'playing'));
            addCastingTiles(out.burst, s.burst.items, casting, holder, o.ownerId);
        }
        addBurstTones(out.burst, s.burst.items, dungeon ? holders.burst[0] ?? null : null);
        const skills = s.cooldown.items.filter(i => i.enabled);
        cooldowns.observe(actorManager.value.entityMap, skills, nameOf);
        cooling = cooldowns.rows(o.now, skills, o.ownerId).filter(r => !hiddenIn(r.id, 'cooldown'));
        out.cooldown = buildCooldownTiles(s.cooldown, cooling, { ownerId: o.ownerId, partyIds: o.party, ownArcana: own, tenths: s.general.tenths });
        return out;
    }

    function announce(fires: AlertFire[], step: AlertStep) {
        // The frame only rules the text; the voice follows the rule and the mute.
        const next = layoutOf('alerts', state.value?.layout).enabled
            ? applyAlerts({
                items: alerts.value, fires, rules: [...settings.value.rules, ...noticeRules(settings.value)], step, nowMs: Date.now(), nextKey: () => ++alertKey,
            })
            : alerts.value.length ? [] : alerts.value;
        if (next !== alerts.value) alerts.value = next;
        if (settings.value.voice.muted) return;
        const lines = fires.filter(f => f.voice).map(f => ({ text: f.voiceText, sound: f.sound, own: ownVoice(f.key ?? f.ruleId), over: () => isOver(f), ...(f.count ? { count: true, first: true } : {}) }));
        if (lines.length) speech.sayAll(lines, settings.value.voice);
    }

    /** Has the sentences made ahead of time: never while a boss is fought, but for the start of a room, where new names turn up. */
    function prepareSpeech() {
        const s = settings.value;
        const ownerId = actorManager.value.ownerEntityId;
        void clips.update(s.voice, () => voiceTexts(s, {
            own: playerName(ownerId),
            mates: partyIds().filter(id => id !== ownerId && !hiddenIn(id, 'all')).map(playerName).filter(x => x),
            ccNameOf: id => ccName(condNameMap.value, id), itemNameOf: it => itemName('ccSelf', String(it.id), it),
            skillNameOf: id => skillNameMap.value[id] ?? `技能 ${id}`,
        }), fighting && nowSec() - session.zoneAt.value > ROOM_START_SEC, Date.now());
    }

    // Replay data never reaches the overlay or its trackers.
    function blank() {
        skipAll();
        if (actorManager.value.currentOnly) dropRead(actorManager.value.entityMap);
        if (dps.value.rows.length || dps.value.boss) { dpsSig = ''; dps.value = { boss: null, fightSec: null, partyDps: 0, rows: [] }; }
        const empty = emptyTiles();
        const sig = sigOf(empty);
        if (sig !== tileSig) { tileSig = sig; tiles.value = empty; }
        if (bossAlive.value) bossAlive.value = false;
        if (bossPresent.value) bossPresent.value = false;
        if (alerts.value.length) alerts.value = [];
        actorManager.value.fieldMarks.length = 0;
        actorManager.value.balls.length = 0;
        safeRoom.reset();
        resetMarks();
        setField(EMPTY_FIELD);
    }

    let ticks = 0;
    const tickMs = computed(() => (settings.value.general.tenths ? FAST_TICK_MS : TICK_MS));
    function tick() {
        if (replaying.value) { blank(); return; }
        computeCc();
        prepareSpeech();
        if (ticks++ % (DPS_MS / tickMs.value) === 0) computeDps();
    }

    const offs: (() => void)[] = [];
    let timer: ReturnType<typeof setInterval> | undefined;
    let gone = false;
    const restart = () => { clearInterval(timer); timer = setInterval(tick, tickMs.value); };
    // `timer` is unset until the overlay has mounted.
    watch(tickMs, () => { if (timer) restart(); });

    onMounted(async () => {
        const reg = async (name: string, cb: (d: unknown) => void) => {
            const off = await onDesktopEvent(name, cb);
            if (off) offs.push(off);
        };
        await reg(OV.settings, d => { settings.value = normalizeOverlaySettings(d); });
        await reg(OV.target, d => {
            const t = (d as { targetId?: unknown } | null)?.targetId;
            if (typeof t === 'string') announced = t;
        });
        await reg(OV.state, d => { if (isOverlayState(d)) state.value = d; });
        if (gone) return;
        session.connect();
        tick();
        restart();
        await emitDesktop(OV.hello, {});
        await emitDesktop(OV.getState);
    });

    onBeforeUnmount(() => {
        gone = true;
        session.close();
        speech.cancel();
        clips.stop();
        if (timer) clearInterval(timer);
        offs.forEach(o => o());
        for (const c of Object.values(collectors)) dcManager.value.removeDamageCollector(c);
    });

    return { settings, state, dps, tiles, bossAlive, bossPresent, inDungeon: session.inDungeon, alerts, field, replaying };
}
