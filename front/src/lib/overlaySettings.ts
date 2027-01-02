import { normalizeMembers, type MemberFilter } from './memberFilter';
import { OLD_SETTINGS } from './overlayLegacy';
import { loadSetting, saveSetting } from './settingsStorage';
import {
    BALL_ITEM, cleanTextLook, type TextLook, defaultCcSection, defaultCooldownSection, defaultDpsLook, defaultFieldLook, defaultGeneral, normalizeCcSection,
    normalizeCooldownSection, normalizeDpsLook, normalizeFieldLook, normalizeOrbsLook, defaultOrbsLook, type OrbsLook, normalizeGeneral,
    DEFAULT_ALERT_COLOR, type SizeChoice,
    type CcSection as CcSectionData, type CcSectionId, type CooldownSection, type DpsLook, type FieldLook, type OverlayGeneral,
} from './overlaySections';

export type SizeStep = 's' | 'm' | 'l';

/** A tracked cooldown: started by a cast of `skillId`, or (ccId > 0) by the caster applying that CC. */
export interface CooldownSkill { skillId: number; cooldownSec: number; ccId: number }

/** `fpx`: the size while `fontSize` is 'c'. `keep`: seconds the text of a CC item stays. */
export interface AlertsOverlaySettings { opacity: number; bg: string; fontSize: SizeChoice; fpx: number; color: string; keep: number }

export type AlertTarget = 'boss' | 'self' | 'party' | 'all';

/** countdown: at remaining seconds. periodic: every N seconds while the conditions hold. appear: when the CC starts. */
export type AlertKind = 'countdown' | 'periodic' | 'appear';
export interface AlertCond { mode: 'absent' | 'present'; ccId: number }
export interface AlertDismiss { condFails: boolean; ccEnds: boolean; replaced: boolean }

export interface AlertRule {
    id: string;
    enabled: boolean;
    kind: AlertKind;
    target: AlertTarget;
    /** Countdown and appear: the watched CC. Periodic: unused, 0. */
    ccId: number;
    /** Countdown: remaining-second points, descending. Periodic: empty. */
    times: number[];
    /** Periodic: seconds between checks. */
    every: number;
    conds: AlertCond[];
    join: 'and' | 'or';
    text: boolean;
    textMessage: string;
    voice: boolean;
    voiceMessage: string;
    /** Seconds a text alert stays. */
    textKeep: number;
    /** Shown large and highlighted. */
    loud: boolean;
    /** Its own size and colour; absent = the panel's. */
    textLook?: Pick<TextLook, 'px' | 'color'>;
    dismiss: AlertDismiss;
    dungeonOnly: boolean;
    /** Absolute path of a .wav played instead of the voice; '' speaks. Local to this machine. */
    sound: string;
}

/** 安全屋: spoken `lead` seconds before it. `sayName`: says the player it comes to. */
export interface SafeRoomSettings { voice: boolean; lead: number; sound: string; sayName: boolean }
/** 信念: spoken `lead` seconds before it fires. `outside`: also shown and spoken outside dungeons. */
export interface FaithSettings { voice: boolean; lead: number; sound: string; outside: boolean }
export interface MechanicsSettings { safeRoom: SafeRoomSettings; faith: FaithSettings; rocks: FieldLook; orbs: OrbsLook }

export const VOICE_MODEL_IDS = ['kokoro', 'melo', 'matcha'] as const;
export type VoiceModel = (typeof VOICE_MODEL_IDS)[number];
/** Files made by a downloaded model replace the Windows voice. `sid`: the voice of kokoro. `names`: also makes the teammates' names. `made`: the voice the player generated, the one reminders use; the others are only a choice so far. Local to this machine. */
export interface AiVoice { on: boolean; model: VoiceModel; sid: number; pitch: number; names: boolean; made: VoicePick | null }
export interface VoicePick { model: VoiceModel; sid: number; pitch: number; rate: number }
/** How one reminder is spoken where it differs from the rest. */
export interface OwnVoice { rate?: number; volume?: number }
/** `own`: by the key of the reminder; local to this machine. */
export interface VoiceSettings { voiceName: string; rate: number; volume: number; muted: boolean; ai: AiVoice; own?: Record<string, OwnVoice> }
export const defaultAiVoice = (): AiVoice => ({ on: false, model: 'matcha', sid: 4, pitch: 0, names: true, made: null });
export const pickedVoice = (v: VoiceSettings): VoicePick => ({ model: v.ai.model, sid: v.ai.model === 'kokoro' ? v.ai.sid : 0, pitch: v.ai.pitch, rate: v.rate });
export const sameVoice = (a: VoicePick | null, b: VoicePick) => !!a && a.model === b.model && a.sid === b.sid && a.pitch === b.pitch && a.rate === b.rate;

export interface OverlaySettings {
    v: typeof SETTINGS_VERSION;
    scale: number;
    general: OverlayGeneral;
    ccBoss: CcSectionData;
    ccSelf: CcSectionData;
    ccParty: CcSectionData;
    burst: CcSectionData;
    misc: CcSectionData;
    cooldown: CooldownSection;
    dpsLook: DpsLook;
    alerts: AlertsOverlaySettings;
    rules: AlertRule[];
    voice: VoiceSettings;
    mechanics: MechanicsSettings;
    /** Per-character visibility; local to this machine, never shared. */
    members: MemberFilter[];
}

export const ALERT_FONT_PX: Record<Exclude<SizeChoice, 'c'>, number> = { s: 12, m: 14, l: 16, xl: 22 };
export const alertPx = (a: AlertsOverlaySettings): number => (a.fontSize === 'c' ? a.fpx : ALERT_FONT_PX[a.fontSize]);
export const DEFAULT_BG = '#0e1013';

/** Saved settings from an older version are replaced by the defaults. */
export const SETTINGS_VERSION = 2;

const PRELUDE = 680;
const LIVELY = 192;
const MARCH = 193;
const TUAN = 1124;

const rule = (o: Pick<AlertRule, 'id' | 'kind' | 'target' | 'ccId'> & Partial<AlertRule>): AlertRule => ({
    enabled: true, times: [], every: DEFAULT_EVERY, conds: [], join: 'and', text: true, textMessage: '',
    voice: false, voiceMessage: '', textKeep: 10, loud: false,
    dismiss: { condFails: false, ccEnds: true, replaced: false }, dungeonOnly: true, sound: '', ...o,
});
const music = (id: string, ccId: number, say: string) => rule({
    id, kind: 'countdown', target: 'self', ccId, times: [30], conds: [{ mode: 'absent', ccId: TUAN }],
    textMessage: '{CC} 剩 {秒} 秒，沒有圖安之魂', voice: true, voiceMessage: `${say} {秒} 秒`,
    dismiss: { condFails: true, ccEnds: true, replaced: false },
});
const bossDebuff = (id: string, ccId: number, say: string) =>
    rule({ id, kind: 'countdown', target: 'boss', ccId, times: [30], voiceMessage: `${say} {秒} 秒` });

/** The rules mogugi used to start with, before the CC items could remind by themselves. */
export function defaultRules(): AlertRule[] {
    return [
        music('d-prelude', PRELUDE, '戰場'),
        music('d-lively', LIVELY, '活潑'),
        music('d-march', MARCH, '進行'),
        bossDebuff('d-def', 1164, '減物保'),
        bossDebuff('d-mdef', 1165, '減魔保'),
        bossDebuff('d-dmg', 1166, '增傷'),
    ].map(r => ({ ...r, enabled: false }));
}

export function defaultOverlaySettings(): OverlaySettings {
    return {
        v: SETTINGS_VERSION,
        scale: 100,
        general: defaultGeneral(),
        ccBoss: defaultCcSection('ccBoss'),
        ccSelf: defaultCcSection('ccSelf'),
        ccParty: defaultCcSection('ccParty'),
        burst: defaultCcSection('burst'),
        misc: defaultCcSection('misc'),
        cooldown: defaultCooldownSection(),
        dpsLook: defaultDpsLook(),
        alerts: { opacity: 60, bg: DEFAULT_BG, fontSize: 'm', fpx: 14, color: DEFAULT_ALERT_COLOR, keep: 5 },
        rules: [],
        voice: { voiceName: '', rate: 1.2, volume: 100, muted: true, ai: defaultAiVoice() },
        mechanics: { safeRoom: { voice: true, lead: 10, sound: '', sayName: false }, faith: { voice: true, lead: 10, sound: '', outside: false }, rocks: defaultFieldLook(), orbs: defaultOrbsLook() },
        members: [],
    };
}

const rec = (v: unknown): Record<string, unknown> =>
    typeof v === 'object' && v !== null ? v as Record<string, unknown> : {};

const bool = (v: unknown, fb: boolean): boolean => typeof v === 'boolean' ? v : fb;

const step = (v: unknown, fb: SizeStep): SizeStep => v === 's' || v === 'm' || v === 'l' ? v : fb;

function opacity(v: unknown, fb: number): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fb;
    return Math.min(100, Math.max(0, Math.round(v)));
}

const color = (v: unknown, fb: string): string =>
    typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fb;

function num(v: unknown, fb: number, lo: number, hi: number): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fb;
    return Math.min(hi, Math.max(lo, v));
}

const str = (v: unknown): string => typeof v === 'string' ? v : '';

const posInt = (v: unknown): number | null =>
    typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;

const DEFAULT_EVERY = 30;
const DEFAULT_TEXT_KEEP = 5;

function intIn(v: unknown, fb: number, lo: number, hi: number): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fb;
    return Math.min(hi, Math.max(lo, Math.round(v)));
}

function normalizeConds(v: unknown): AlertCond[] {
    if (!Array.isArray(v)) return [];
    const out: AlertCond[] = [];
    for (const x of v) {
        const c = rec(x);
        const ccId = posInt(c.ccId);
        if ((c.mode === 'absent' || c.mode === 'present') && ccId !== null) out.push({ mode: c.mode, ccId });
    }
    return out;
}

function normalizeRule(v: unknown): AlertRule | null {
    const r = rec(v);
    const target = r.target;
    const kind = r.kind;
    if (typeof r.id !== 'string' || r.id === '') return null;
    if (kind !== 'countdown' && kind !== 'periodic' && kind !== 'appear') return null;
    if (target !== 'boss' && target !== 'self' && target !== 'party' && target !== 'all') return null;
    let ccId = 0;
    let times: number[] = [];
    if (kind !== 'periodic') {
        const id = posInt(r.ccId);
        if (id === null) return null;
        ccId = id;
    }
    if (kind === 'countdown') {
        times = Array.isArray(r.times)
            ? [...new Set(r.times
                .filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0)
                .map(x => Math.round(x))
                .filter(x => x > 0))].sort((a, b) => b - a)
            : [];
        if (times.length === 0) return null;
    }
    const d = rec(r.dismiss);
    const out: AlertRule = {
        id: r.id,
        enabled: bool(r.enabled, true),
        kind,
        target,
        ccId,
        times,
        every: intIn(r.every, DEFAULT_EVERY, 1, 3600),
        conds: normalizeConds(r.conds),
        join: r.join === 'or' ? 'or' : 'and',
        text: bool(r.text, true),
        textMessage: typeof r.textMessage === 'string' ? r.textMessage : '',
        voice: bool(r.voice, true),
        voiceMessage: typeof r.voiceMessage === 'string' ? r.voiceMessage : '',
        textKeep: intIn(r.textKeep, DEFAULT_TEXT_KEEP, 1, 600),
        loud: bool(r.loud, false),
        ...cleanTextLook(r.textLook),
        dismiss: {
            condFails: bool(d.condFails, false),
            ccEnds: bool(d.ccEnds, false),
            replaced: bool(d.replaced, false),
        },
        dungeonOnly: bool(r.dungeonOnly, true),
        sound: str(r.sound),
    };
    // Only a rule saved before `dungeonOnly` existed can still carry the old text.
    return 'dungeonOnly' in r ? out : shortVoice(out);
}

/** Replaces the longer built-in voice text a saved default rule still carries. */
function shortVoice(r: AlertRule): AlertRule {
    const d = defaultRules().find(x => x.id === r.id && x.ccId === r.ccId);
    const old = r.target === 'boss' ? '' : '{CC}剩{秒}秒，沒有圖安';
    // A blank voice reads the text, which may be the player's own.
    return d && r.voiceMessage === old && (old || !r.textMessage) ? { ...r, voiceMessage: d.voiceMessage } : r;
}

const normalizeRules = (v: unknown): AlertRule[] =>
    Array.isArray(v) ? v.map(normalizeRule).filter(r => r !== null) : [];

/** A saved CC section; v1 settings carry only `cc.iconSize`, which sets the three CC sections' size. */
function normalizeSection(root: Record<string, unknown>, id: CcSectionId): CcSectionData {
    const saved = root[id];
    if (typeof saved === 'object' && saved !== null) return normalizeCcSection(saved, id);
    const legacy = rec(root.cc).iconSize;
    const s = normalizeCcSection(null, id);
    if (id !== 'burst' && id !== 'misc' && (legacy === 's' || legacy === 'm' || legacy === 'l')) s.look.size = legacy;
    return s;
}

function normalizeSafeRoom(v: unknown, d: SafeRoomSettings): SafeRoomSettings {
    const r = rec(v);
    return {
        voice: bool(r.voice, d.voice),
        lead: intIn(r.lead, d.lead, 1, 60),
        sound: str(r.sound),
        sayName: bool(r.sayName, d.sayName),
    };
}

function normalizeFaith(v: unknown, d: FaithSettings): FaithSettings {
    const r = rec(v);
    return { voice: bool(r.voice, d.voice), lead: intIn(r.lead, d.lead, 1, 60), sound: str(r.sound), outside: bool(r.outside, d.outside) };
}

function normalizeAiVoice(v: unknown): AiVoice {
    const r = rec(v);
    const d = defaultAiVoice();
    const m = rec(r.made);
    const made = VOICE_MODEL_IDS.find(x => x === m.model);
    return {
        on: bool(r.on, d.on), model: VOICE_MODEL_IDS.find(m => m === r.model) ?? d.model, sid: intIn(r.sid, d.sid, 0, 102),
        pitch: intIn(r.pitch, d.pitch, -20, 40), names: bool(r.names, d.names), 
        made: made ? { model: made, sid: intIn(m.sid, 0, 0, 102), pitch: intIn(m.pitch, 0, -20, 40), rate: num(m.rate, 1.2, 0.6, 1.8) } : null,
    };
}

function normalizeOwnVoices(v: unknown): Pick<VoiceSettings, 'own'> {
    const own: Record<string, OwnVoice> = {};
    for (const [key, x] of Object.entries(rec(v))) {
        const { rate, volume } = rec(x);
        const o = { ...(typeof rate === 'number' ? { rate: num(rate, 1.2, 0.6, 1.8) } : {}), ...(typeof volume === 'number' ? { volume: num(volume, 100, 0, 100) } : {}) };
        if (Object.keys(o).length) own[key] = o;
    }
    return Object.keys(own).length ? { own } : {};
}

/** Fills missing or invalid fields from the defaults, clamps opacity, dedups lists. */
export function normalizeOverlaySettings(v: unknown): OverlaySettings {
    const d = defaultOverlaySettings();
    const dps = rec(rec(v).dps);
    const al = rec(rec(v).alerts);
    const vo = rec(rec(v).voice);
    return {
        v: SETTINGS_VERSION,
        scale: num(rec(v).scale, d.scale, 80, 150),
        general: normalizeGeneral(rec(v).general),
        ccBoss: normalizeSection(rec(v), 'ccBoss'),
        ccSelf: normalizeSection(rec(v), 'ccSelf'),
        ccParty: normalizeSection(rec(v), 'ccParty'),
        burst: normalizeSection(rec(v), 'burst'),
        misc: normalizeSection(rec(v), 'misc'),
        cooldown: normalizeCooldownSection(rec(v).cooldown),
        dpsLook: normalizeDpsLook(rec(v).dpsLook, dps),
        alerts: {
            opacity: opacity(al.opacity, d.alerts.opacity),
            bg: color(al.bg, d.alerts.bg),
            fontSize: al.fontSize === 'xl' || al.fontSize === 'c' ? al.fontSize : step(al.fontSize, 'm'),
            fpx: intIn(al.fpx, d.alerts.fpx, 10, 60),
            color: color(al.color, d.alerts.color),
            keep: intIn(al.keep, d.alerts.keep, 1, 60),
        },
        rules: normalizeRules(rec(v).rules),
        voice: {
            voiceName: typeof vo.voiceName === 'string' ? vo.voiceName : d.voice.voiceName,
            rate: num(vo.rate, d.voice.rate, 0.6, 1.8),
            volume: num(vo.volume, d.voice.volume, 0, 100),
            muted: bool(vo.muted, d.voice.muted),
            ai: normalizeAiVoice(vo.ai), ...normalizeOwnVoices(vo.own),
        },
        mechanics: {
            safeRoom: normalizeSafeRoom(rec(rec(v).mechanics).safeRoom, d.mechanics.safeRoom),
            faith: normalizeFaith(rec(rec(v).mechanics).faith, d.mechanics.faith),
            rocks: normalizeFieldLook(rec(rec(v).mechanics).rocks),
            orbs: normalizeOrbsLook(rec(rec(v).mechanics).orbs),
        },
        members: normalizeMembers(rec(v).members),
    };
}

/** Settings of v0.8.2 or older, which had no mechanics. */
export const isOldSettings = (v: unknown): boolean => !('mechanics' in rec(v));

/** Settings from before the mechanics, already normalized: what is new stays silent, and 信念 shows where it did. */
export function upgradeSettings(s: OverlaySettings): OverlaySettings {
    // The built-in rules that were never turned on or edited go.
    const unused = new Set(defaultRules().map(r => JSON.stringify(normalizeRule(r))));
    const { safeRoom, faith } = s.mechanics;
    return {
        ...s,
        rules: s.rules.filter(r => !unused.has(JSON.stringify(r))),
        misc: { ...s.misc, items: s.misc.items.map(it => (it.id === BALL_ITEM ? { ...it, notices: undefined } : it)) },
        mechanics: { ...s.mechanics, safeRoom: { ...safeRoom, voice: false }, faith: { ...faith, voice: false, outside: true } },
    };
}

const KEY = 'overlay';
const CUSTOM = 'overlayCustom';
const isAny = (_v: unknown): _v is unknown => true;

const stored = (): unknown => loadSetting<unknown>(KEY, null, isAny) ?? null;

/** False while the player has changed nothing of the overlay: it then follows the defaults of each version. */
export const loadOverlayCustom = (): boolean =>
    loadSetting(CUSTOM, stored() !== null, (v): v is boolean => typeof v === 'boolean');
export const saveOverlayCustom = (on: boolean): void => saveSetting(CUSTOM, on);

export function loadOverlaySettings(): OverlaySettings {
    const saved = stored();
    const custom = loadOverlayCustom();
    if (custom && saved === null) return upgradeSettings(normalizeOverlaySettings(OLD_SETTINGS));
    const old = typeof saved !== 'object' || saved === null || (saved as { v?: unknown }).v !== SETTINGS_VERSION;
    if (old) return defaultOverlaySettings();
    const s = normalizeOverlaySettings(saved);
    // Teammates and the voice are the player's own and no reason to stay with old defaults.
    if (!custom) return { ...defaultOverlaySettings(), members: s.members, voice: s.voice };
    return isOldSettings(saved) ? upgradeSettings(s) : s;
}

export function saveOverlaySettings(s: OverlaySettings): void {
    saveSetting(KEY, s);
}
