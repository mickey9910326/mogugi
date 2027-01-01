export type SizeChoice = 's' | 'm' | 'l' | 'xl' | 'c';
export type SizePresets = Partial<Record<Exclude<SizeChoice, 'c'>, number>>;
export const ICON_SIZE_PX: Record<'s' | 'm' | 'l' | 'xl', number> = { s: 28, m: 36, l: 44, xl: 56 };
export const TEXT_PX: Record<'s' | 'm' | 'l' | 'xl', number> = { s: 10, m: 12, l: 14, xl: 17 };
export const DPS_FONT_PX: Record<'s' | 'm' | 'l' | 'xl', number> = { s: 12, m: 14, l: 17, xl: 20 };

/** `pad`: px the background reaches past the icons; absent follows the general one, then DEFAULT_PAD. */
export interface PanelBg { color: string; alpha: number; pad?: number }
export const DEFAULT_PAD = 3;
export const MAX_PAD = 20;
export interface OverlayGeneral {
    bg: PanelBg; warn: string; gone: string; ok: string;
    /** Countdowns to 0.1 s, redrawn every 0.1 s. Only present when on; never taken from a share code. */
    tenths?: true;
}

export type CcSectionId = 'ccBoss' | 'ccSelf' | 'ccParty' | 'burst' | 'misc';
export type SectionId = CcSectionId | 'cooldown';
export const CC_SECTION_IDS: readonly CcSectionId[] = ['ccBoss', 'ccSelf', 'ccParty', 'burst', 'misc'];

export type CcNames = 'label' | 'member' | 'none';
export interface IconRef { kind: 'cc' | 'skill'; id: number }
/** `title`: show the section name above the icons (section and group frames). */
export type Arrange = 'flow' | 'byMember';
export type GapMode = 'keep' | 'pack';
export const TITLE_MAX = 16;
/** `titleText`: '' means the section's own name. `arrange`/`gap`: how tiles lay out in the frame. */
export interface CcLook {
    size: SizeChoice; px: number; text: SizeChoice; tpx: number; names: CcNames; dim: number; bg: PanelBg | null; title: boolean;
    titleText: string; arrange: Arrange; gap: GapMode;
}
/** When a CC item can remind: it starts, it is about to end, it is gone. */
export type NoticeKind = 'appear' | 'warn' | 'gone';
export const NOTICE_KINDS: readonly NoticeKind[] = ['appear', 'warn', 'gone'];
/** Empty messages use the built-in sentence. `sound`: a .wav on this machine played instead of the voice. */
/** How one reminder is written; what is absent follows the panel. */
export interface TextLook { px?: number; color?: string; keep?: number; loud?: true }
export interface CcNotice { text: boolean; voice: boolean; textMessage: string; voiceMessage: string; sound: string; textLook?: TextLook }
export const emptyNotice = (): CcNotice => ({ text: false, voice: false, textMessage: '', voiceMessage: '', sound: '' });
export interface CcItem {
    id: number; ids: number[]; enabled: boolean; label: string; icon: IconRef;
    warnSec: number; warnHl: boolean; goneHl: boolean; renew: number;
    /** 自身秘法: show the item only when MY arcana is listed. */
    arcana: number[];
    /** 隊友秘法 (ccParty): show the tile of a player only when THEIR arcana is listed. */
    mateArcana: number[];
    /** 爆發提示 only: colours that differ from TONES. */
    tones?: Partial<Record<ToneKey, string>>;
    /** 爆發提示 only: opacity of each state in percent; absent = the look's. */
    dims?: Partial<Record<ToneKey, number>>;
    /** Text and voice reminders; a kind is absent while nothing of it is set. */
    notices?: Partial<Record<NoticeKind, CcNotice>>;
    /** Seconds left at which `warn` reminds, largest first; absent = warnSec. */
    warnAt?: number[];
    /** 籠罩之神的奇蹟 only: `warn` tells every second from then on. */
    count?: true;
    /** 爆發提示 only: nothing is shown while there is no effect. */
    noneOff?: true;
}
export const warnPoints = (it: CcItem): number[] => it.warnAt ?? [it.warnSec];
/** `withSelf`: 隊伍 CC only, the own character is its first row and 自身 CC shows and tells nothing. */
export interface CcSection { look: CcLook; items: CcItem[]; withSelf?: true }

export type CooldownWho = 'self' | 'party' | 'all';
export interface CooldownItem { skillId: number; cooldownSec: number; ccId: number; enabled: boolean; who: CooldownWho; arcana: number[]; /** Reminds when the cooldown ends; absent while nothing is set. */ ready?: CcNotice }
export interface CooldownLook {
    size: SizeChoice; px: number; text: SizeChoice; tpx: number; names: boolean; bg: PanelBg | null; title: boolean;
    titleText: string; arrange: Arrange; gap: GapMode;
}
export interface CooldownSection { look: CooldownLook; items: CooldownItem[] }

export interface DpsLook {
    font: SizeChoice; fpx: number; bg: PanelBg | null;
    columns: { dps: boolean; total: boolean; share: boolean };
    top: { boss: boolean; hpPct: boolean; hpLeft: boolean; time: boolean; partyDps: boolean };
}

export const MUSIC_CC: readonly number[] = [680, 192, 193];
export const TUAN_CC = 1124;
/** 爆發提示: the time until a song being played starts to work, apart from 戰吼 itself; a made-up id. */
export const WARCRY_PLAY_ITEM = 900207;
/** The three states of a 爆發提示 tile: counting down to the effect, no effect, in effect. */
export type ToneKey = 'cast' | 'none' | 'on';
export const TONES: Record<ToneKey, string> = { cast: '#e8a33d', none: '#8a93a0', on: '#5cc26a' };
export const toneOf = (item: CcItem, key: ToneKey): string => item.tones?.[key] ?? TONES[key];
export const dimOf = (item: CcItem, key: ToneKey, look: CcLook): number => item.dims?.[key] ?? look.dim;
/** The states an item can be in: only a song and 崩壞 are announced before they work. */
export const toneKeysOf = (id: number): ToneKey[] => id === WARCRY_PLAY_ITEM || id === 803 ? ['cast', 'none', 'on'] : ['none', 'on'];
/** What the states are called; one counted down before it works is named by what is going on. */
export const toneName = (id: number, k: ToneKey): string =>
    k === 'none' ? '沒有' : k === 'on' ? '生效中' : id === WARCRY_PLAY_ITEM ? '演奏中' : '施放中';
/** 雜項 items with settings of their own instead of those of a CC; the ids of the boss mechanics are made up. */
export const SAFE_ROOM_ITEM = 907622;
export const BALL_ITEM = 952407;
export const FAITH_ITEM = 428;
export const MECHANIC_NAMES: Record<number, string> = { [FAITH_ITEM]: '信念', [SAFE_ROOM_ITEM]: '四王安全屋（安樂的碎片）', [BALL_ITEM]: '三四王紅球（籠罩之神的奇蹟）' };
/** The longest 籠罩之神的奇蹟 stays up. */
export const BALL_MAX_SEC = 20;
/** What an item can remind of; 信念 and 安全屋 speak by settings of their own. */
export const noticeKindsOf = (section: SectionId, id: number): readonly NoticeKind[] =>
    section !== 'misc' ? NOTICE_KINDS : id === BALL_ITEM ? ['appear', 'warn'] : id in MECHANIC_NAMES ? [] : NOTICE_KINDS;

const DEFAULT_PANEL = '#0e1013';
export const DEFAULT_ALERT_COLOR = '#ffffff';
const LABEL_MAX = 6;
const ARCANA_MAX = 10;

export const iconPx = (look: { size: SizeChoice; px: number }): number =>
    look.size === 'c' ? look.px : ICON_SIZE_PX[look.size];
export const textPx = (look: { text: SizeChoice; tpx: number }): number =>
    look.text === 'c' ? look.tpx : TEXT_PX[look.text];
export const dpsFontPx = (look: Pick<DpsLook, 'font' | 'fpx'>): number => look.font === 'c' ? look.fpx : DPS_FONT_PX[look.font];

export const defaultGeneral = (): OverlayGeneral => ({
    bg: { color: DEFAULT_PANEL, alpha: 0 }, warn: '#e8a33d', gone: '#e5534b', ok: '#5cc26a',
});

export function defaultDpsLook(): DpsLook {
    return {
        font: 'm', fpx: 14, bg: { color: DEFAULT_PANEL, alpha: 25 },
        columns: { dps: true, total: false, share: true },
        top: { boss: true, hpPct: true, hpLeft: false, time: true, partyDps: true },
    };
}

export function defaultCcItem(section: CcSectionId, id: number, label: string): CcItem {
    const preset = defaultCcSection(section).items.find(i => i.id === id);
    if (preset) return preset;
    return {
        id, ids: [id], enabled: true, label, icon: { kind: 'cc', id },
        warnSec: 30, warnHl: true, goneHl: true, renew: 0, arcana: [], mateArcana: [],
    };
}

export const defaultCooldownItem = (skillId: number): CooldownItem =>
    ({ skillId, cooldownSec: 60, ccId: 0, enabled: true, who: 'party', arcana: [] });

const cc = (id: number, label: string, o: Partial<CcItem> = {}): CcItem => ({
    id, ids: [id], enabled: true, label, icon: { kind: 'cc', id },
    warnSec: 30, warnHl: true, goneHl: true, renew: 0, arcana: [], mateArcana: [], ...o,
});

export function defaultCcSection(id: CcSectionId): CcSection {
    const look: CcLook = { size: 'm', px: 36, text: 'm', tpx: 12, names: 'label', dim: 40, bg: null, title: false, titleText: '', arrange: 'flow', gap: 'keep' };
    const tell = (): CcNotice => ({ ...emptyNotice(), text: true, voice: true });
    const song = { notices: { warn: tell() }, warnAt: [25] };
    switch (id) {
        case 'ccBoss':
            return { look: { ...look, title: true }, items: [
                cc(1164, '減物保'), cc(1165, '減魔保'), cc(1166, '增傷'),
                cc(323, '憤衝', { icon: { kind: 'skill', id: 20018 }, arcana: [1] }),
                cc(1122, '槍手之眼', { arcana: [7] }), cc(1161, '弦音編織', { arcana: [9] }),
            ] };
        case 'ccSelf':
            return { look: { ...look, title: true }, items: [
                cc(680, '戰場', { renew: TUAN_CC }), cc(192, '活潑', { renew: TUAN_CC, arcana: [2, 3, 8] }),
                cc(193, '進行', { renew: TUAN_CC }),
                cc(476, '銳貫', { ids: [476, 511], icon: { kind: 'cc', id: 511 }, warnSec: 15 }),
                cc(63, '攻水', { arcana: [1, 4, 5, 6, 7, 9, 10] }),
                cc(1121, '魔法攻擊力強', { arcana: [3] }), cc(1150, '鍊金術傷害增', { arcana: [8] }),
                cc(1225, '倉鼠'),
                cc(1120, '賦予自然力', { arcana: [1] }), cc(1123, '鍊合轉換', { arcana: [7] }), cc(1145, '觸媒效應', { arcana: [8] }),
                cc(1174, '絕對狂怒', { arcana: [10] }), cc(1221, '疾風貫穿', { arcana: [10] }),
            ] };
        case 'ccParty':
            return { look: { ...look, names: 'member', title: true, arrange: 'byMember' }, items: [
                cc(680, '戰場', { renew: TUAN_CC, mateArcana: [1, 4, 5, 6, 7, 9, 10], ...song }),
                cc(192, '活潑', { renew: TUAN_CC, mateArcana: [2, 3, 8], ...song }),
                cc(193, '進行', { renew: TUAN_CC, ...song }),
                cc(63, '攻水', { mateArcana: [1, 4, 5, 6, 7, 8, 9, 10] }),
                cc(1121, '攻水', { mateArcana: [3] }), cc(1150, '攻水', { mateArcana: [8] }),
                cc(476, '銳貫', { ids: [476, 511], icon: { kind: 'cc', id: 511 }, mateArcana: [1, 3, 4, 5, 6, 7, 8, 9, 10] }),
                cc(1120, '自然力', { mateArcana: [1] }),
                cc(1225, '倉鼠', { mateArcana: [1, 3, 4, 5, 6, 7, 8, 9, 10] }),
                cc(1123, '鍊合轉換', { mateArcana: [7] }), cc(1145, '觸媒效應', { mateArcana: [7, 8] }),
                cc(1174, '絕對狂怒'), cc(1221, '疾風貫穿'), cc(471, '娃娃同行獎勵', { icon: { kind: 'cc', id: 261 } }),
            ] };
        case 'misc':
            return { look: { ...look, size: 'l' }, items: [
                cc(FAITH_ITEM, '信念', { icon: { kind: 'cc', id: 21 }, warnHl: false, goneHl: false }),
                cc(SAFE_ROOM_ITEM, '安全屋', { icon: { kind: 'cc', id: 694 }, warnSec: 10, goneHl: false }),
                cc(BALL_ITEM, '神的奇蹟', { icon: { kind: 'cc', id: 16 }, warnSec: 5, goneHl: false, notices: { warn: tell() } }),
            ] };
        case 'burst':
            return { look: { ...look, size: 'c', px: 52, dim: 100 }, items: [
                cc(516, '覺醒', { warnHl: false, goneHl: false }), cc(900206, '戰吼', { warnHl: false, goneHl: false }),
                cc(803, '崩壞', { icon: { kind: 'skill', id: 59005 }, warnHl: false, goneHl: false }),
                cc(WARCRY_PLAY_ITEM, '演奏中', { icon: { kind: 'cc', id: 900206 }, warnHl: false, goneHl: false }),
            ] };
    }
}

export function defaultCooldownSection(): CooldownSection {
    const it = (skillId: number, cooldownSec: number, ccId: number): CooldownItem =>
        ({ ...defaultCooldownItem(skillId), cooldownSec, ccId });
    return {
        look: { size: 'm', px: 36, text: 'm', tpx: 12, names: true, bg: null, title: true, titleText: '', arrange: 'flow', gap: 'keep' },
        items: [it(59005, 180, 803), it(59143, 60, 0), it(59123, 30, 0), it(59163, 45, 0)],
    };
}

export const itemKey = (item: CcItem | CooldownItem): string => String('id' in item ? item.id : item.skillId);
export const unitId = (section: SectionId, key: string): string => `${section}-${key}`;

/** Section order: keys in `order` that exist, then the rest in settings order. */
export function orderedKeys(keys: string[], order: string[] | undefined): string[] {
    const out: string[] = [];
    for (const k of order ?? []) if (keys.includes(k) && !out.includes(k)) out.push(k);
    for (const k of keys) if (!out.includes(k)) out.push(k);
    return out;
}

const rec = (v: unknown): Record<string, unknown> =>
    typeof v === 'object' && v !== null ? v as Record<string, unknown> : {};
const bool = (v: unknown, fb: boolean): boolean => typeof v === 'boolean' ? v : fb;
const color = (v: unknown, fb: string): string =>
    typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fb;
function int(v: unknown, fb: number, lo: number, hi: number): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fb;
    return Math.min(hi, Math.max(lo, Math.round(v)));
}
/** Rounds to one decimal place: some skills have cooldowns like 2.5 s. */
export const roundTenth = (v: number): number => Math.round(v * 10) / 10;
function tenth(v: unknown, fb: number, lo: number, hi: number): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fb;
    return Math.min(hi, Math.max(lo, roundTenth(v)));
}
const posInt = (v: unknown): number | null =>
    typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
const size = (v: unknown, fb: SizeChoice): SizeChoice =>
    v === 's' || v === 'm' || v === 'l' || v === 'xl' || v === 'c' ? v : fb;

function bg(v: unknown, fb: PanelBg | null): PanelBg | null {
    if (typeof v !== 'object' || v === null) return fb;
    const r = rec(v);
    return {
        color: color(r.color, DEFAULT_PANEL), alpha: int(r.alpha, 35, 0, 100),
        ...(typeof r.pad === 'number' ? { pad: int(r.pad, DEFAULT_PAD, 0, MAX_PAD) } : {}),
    };
}

/** Free text for a title or frame name: control characters dropped, at most TITLE_MAX characters. */
export const cleanTitleText = (v: unknown): string =>
    typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, '')).slice(0, TITLE_MAX).join('') : '';
const arrange = (v: unknown, fb: Arrange): Arrange => v === 'byMember' || v === 'flow' ? v : fb;
const gapMode = (v: unknown): GapMode => v === 'pack' ? 'pack' : 'keep';

function idArray(v: unknown, max = Infinity): number[] {
    const out: number[] = [];
    if (Array.isArray(v)) for (const x of v) {
        const n = posInt(x);
        if (n !== null && n <= max && !out.includes(n)) out.push(n);
    }
    return out;
}

function burstFields(r: Record<string, unknown>, id: number): Pick<CcItem, 'tones' | 'dims' | 'noneOff'> {
    const t = rec(r.tones), o = rec(r.dims);
    const dims = toneKeysOf(id).filter(k => typeof o[k] === 'number').map(k => [k, int(o[k], 100, 10, 100)] as const);
    const own = toneKeysOf(id).map(k => [k, color(t[k], TONES[k])] as const).filter(([k, c]) => c !== TONES[k]);
    return { ...(own.length ? { tones: Object.fromEntries(own) } : {}), ...(dims.length ? { dims: Object.fromEntries(dims) } : {}), ...(r.noneOff === true ? { noneOff: true as const } : {}) };
}

export function cleanTextLook(v: unknown): { textLook?: TextLook } {
    const r = rec(v);
    const own = color(r.color, '');
    const textLook: TextLook = {
        ...(typeof r.px === 'number' ? { px: int(r.px, 14, 10, 60) } : {}), ...(own ? { color: own } : {}),
        ...(typeof r.keep === 'number' ? { keep: int(r.keep, 5, 1, 600) } : {}), ...(r.loud === true ? { loud: true as const } : {}),
    };
    return Object.keys(textLook).length ? { textLook } : {};
}

const message = (v: unknown): string => (typeof v === 'string' ? v : '');
function cleanNotice(v: unknown): CcNotice | undefined {
    const r = rec(v);
    const n: CcNotice = {
        text: bool(r.text, false), voice: bool(r.voice, false),
        textMessage: message(r.textMessage), voiceMessage: message(r.voiceMessage), sound: message(r.sound), ...cleanTextLook(r.textLook),
    };
    return n.text || n.voice || n.textMessage || n.voiceMessage || n.sound || n.textLook ? n : undefined;
}
/** Keeps only what is set, so an item without reminders stays as it was before they existed. */
export function cleanNotices(v: unknown): Pick<CcItem, 'notices'> {
    const out: Partial<Record<NoticeKind, CcNotice>> = {};
    for (const k of NOTICE_KINDS) {
        const n = cleanNotice(rec(v)[k]);
        if (n) out[k] = n;
    }
    return Object.keys(out).length ? { notices: out } : {};
}
export function cleanWarnAt(v: unknown): Pick<CcItem, 'warnAt'> {
    const list = idArray(v, 600).sort((a, b) => b - a).slice(0, 10);
    return list.length ? { warnAt: list } : {};
}

/** The section with each reminder's .wav replaced by what `soundOf` gives. */
export const withSounds = (sec: CcSection, soundOf: (item: CcItem, kind: NoticeKind) => string): CcSection => ({
    ...sec,
    items: sec.items.map(it => (it.notices ? {
        ...it, notices: Object.fromEntries(Object.entries(it.notices).map(([k, n]) => [k, { ...n, sound: soundOf(it, k as NoticeKind) }])),
    } : it)),
});
/** The same for the cooldowns. */
export const withReadySounds = (sec: CooldownSection, soundOf: (skillId: number) => string): CooldownSection => ({
    ...sec, items: sec.items.map(it => (it.ready ? { ...it, ready: { ...it.ready, sound: soundOf(it.skillId) } } : it)),
});

function normalizeCcItem(v: unknown, section: CcSectionId): CcItem | null {
    const r = rec(v);
    const id = posInt(r.id);
    if (id === null) return null;
    const d = defaultCcItem(section, id, '');
    const ic = rec(r.icon);
    const iconId = posInt(ic.id);
    const label = typeof r.label === 'string' ? Array.from(r.label).slice(0, LABEL_MAX).join('') : d.label;
    const warnSec = int(r.warnSec, d.warnSec, 1, 600);
    // Saved before the ball had a highlight: with the 30 s and the 'off' every item started from.
    const mech = section === 'misc' && id in MECHANIC_NAMES;
    const old = mech && id === BALL_ITEM && warnSec > BALL_MAX_SEC;
    return {
        id,
        ids: [id, ...idArray(r.ids).filter(x => x !== id)],
        enabled: bool(r.enabled, true),
        label,
        icon: (ic.kind === 'cc' || ic.kind === 'skill') && iconId !== null ? { kind: ic.kind, id: iconId } : d.icon,
        warnSec: old ? d.warnSec : warnSec,
        warnHl: old ? d.warnHl : bool(r.warnHl, d.warnHl),
        goneHl: bool(r.goneHl, d.goneHl),
        renew: posInt(r.renew) ?? 0,
        arcana: idArray(r.arcana, ARCANA_MAX),
        mateArcana: idArray(r.mateArcana, ARCANA_MAX),
        ...(section === 'burst' ? burstFields(r, id) : mech && id === BALL_ITEM ? { ...cleanNotices(r.notices), ...(r.count === true ? { count: true as const } : {}) } : mech ? {} : { ...cleanNotices(r.notices), ...cleanWarnAt(r.warnAt) }),
    };
}

export function normalizeCcSection(v: unknown, id: CcSectionId): CcSection {
    const d = defaultCcSection(id);
    const r = rec(v);
    const l = rec(r.look);
    const items: CcItem[] = [];
    if (Array.isArray(r.items)) {
        for (const x of r.items) {
            const it = normalizeCcItem(x, id);
            if (it && !items.some(o => o.id === it.id)) items.push(it);
        }
    }
    let kept = Array.isArray(r.items) ? items : d.items;
    // The burst items are a fixed set: players turn them on and off, not add their own.
    if (id === 'burst') {
        kept = kept.filter(i => d.items.some(x => x.id === i.id));
        kept.push(...d.items.filter(x => !kept.some(i => i.id === x.id)));
    }
    // The mechanics are always there, also in settings saved before they existed. 信念 could be removed then: it stays off.
    if (id === 'misc') {
        kept.push(...d.items.filter(x => x.id in MECHANIC_NAMES && !kept.some(i => i.id === x.id))
            .map(x => (x.id === FAITH_ITEM ? { ...x, enabled: false } : x)));
    }
    return { look: normalizeCcLook(l, d.look), items: kept, ...(id === 'ccParty' && r.withSelf === true ? { withSelf: true as const } : {}) };
}

/** The items without the fixed ones left at their defaults, when reading them back adds those again. */
export function itemsToShare(sec: CcSection, id: CcSectionId): CcItem[] {
    const d = new Map(defaultCcSection(id).items.map(i => [i.id, JSON.stringify(i)]));
    const items = sec.items.filter(i => !(i.id === WARCRY_PLAY_ITEM || (i.id in MECHANIC_NAMES && i.id !== FAITH_ITEM)) || JSON.stringify(i) !== d.get(i.id));
    return JSON.stringify(normalizeCcSection({ items }, id).items) === JSON.stringify(sec.items) ? items : sec.items;
}

/** `l`: a raw look object; `d`: the defaults for missing or invalid fields. */
export function normalizeCcLook(l: unknown, d: CcLook): CcLook {
    const r = rec(l);
    return {
        size: size(r.size, d.size),
        px: int(r.px, d.px, 16, 96),
        text: size(r.text, d.text),
        tpx: int(r.tpx, d.tpx, 9, 24),
        names: r.names === 'label' || r.names === 'member' || r.names === 'none' ? r.names : d.names,
        dim: int(r.dim, d.dim, 10, 100),
        bg: bg(r.bg, null),
        title: bool(r.title, d.title),
        titleText: cleanTitleText(r.titleText),
        arrange: arrange(r.arrange, d.arrange),
        gap: gapMode(r.gap),
    };
}

function normalizeCooldownItem(v: unknown): CooldownItem | null {
    const r = rec(v);
    const skillId = posInt(r.skillId);
    if (skillId === null) return null;
    const ready = cleanNotice(r.ready);
    return {
        skillId,
        cooldownSec: tenth(r.cooldownSec, 60, 1, 3600),
        ccId: posInt(r.ccId) ?? 0,
        enabled: bool(r.enabled, true),
        who: r.who === 'self' || r.who === 'party' || r.who === 'all' ? r.who : 'party',
        arcana: idArray(r.arcana, ARCANA_MAX), ...(ready ? { ready } : {}),
    };
}

export function normalizeCooldownSection(v: unknown): CooldownSection {
    const d = defaultCooldownSection();
    const r = rec(v);
    const l = rec(r.look);
    const items: CooldownItem[] = [];
    if (Array.isArray(r.items)) {
        for (const x of r.items) {
            const it = normalizeCooldownItem(x);
            if (it && !items.some(o => o.skillId === it.skillId)) items.push(it);
        }
    }
    return { look: normalizeCooldownLook(l, d.look), items: Array.isArray(r.items) ? items : d.items };
}

export function normalizeCooldownLook(l: unknown, d: CooldownLook): CooldownLook {
    const r = rec(l);
    return {
        size: size(r.size, d.size),
        px: int(r.px, d.px, 16, 96),
        text: size(r.text, d.text),
        tpx: int(r.tpx, d.tpx, 9, 24),
        names: bool(r.names, d.names),
        bg: bg(r.bg, null),
        title: bool(r.title, d.title),
        titleText: cleanTitleText(r.titleText),
        arrange: arrange(r.arrange, d.arrange),
        gap: gapMode(r.gap),
    };
}

/** The look of a mechanic drawn without icons. A null bg follows the general background. */
export type FieldLook = Pick<DpsLook, 'font' | 'fpx' | 'bg'>;
export const defaultFieldLook = (): FieldLook => ({ font: 'm', fpx: 14, bg: null });
export function normalizeFieldLook(v: unknown, d = defaultFieldLook()): FieldLook {
    const r = rec(v);
    return { font: size(r.font, d.font), fpx: int(r.fpx, d.fpx, 10, 40), bg: bg(r.bg, null) };
}

/** 四王 65% 三球 also has the colours of its texts and life bars. */
export type OrbColor = 'text' | 'clock' | 'bar';
export type OrbsLook = FieldLook & Record<OrbColor, string>;
export const ORB_COLORS: Record<OrbColor, string> = { text: '#ffffff', clock: '#e0b040', bar: '#c0392b' };
export const defaultOrbsLook = (): OrbsLook => ({ ...defaultFieldLook(), font: 'l', ...ORB_COLORS });
export function normalizeOrbsLook(v: unknown): OrbsLook {
    const r = rec(v);
    return {
        ...normalizeFieldLook(v, defaultOrbsLook()),
        text: color(r.text, ORB_COLORS.text), clock: color(r.clock, ORB_COLORS.clock), bar: color(r.bar, ORB_COLORS.bar),
    };
}

export function normalizeGeneral(v: unknown): OverlayGeneral {
    const d = defaultGeneral();
    const r = rec(v);
    return {
        bg: bg(r.bg, d.bg) as PanelBg,
        warn: color(r.warn, d.warn),
        gone: color(r.gone, d.gone),
        ok: color(r.ok, d.ok),
        ...(r.tenths === true ? { tenths: true as const } : {}),
    };
}

/** `v`: the saved look. `legacy`: the v0.6.0 `dps` object, used only when there is no saved look. */
export function normalizeDpsLook(v: unknown, legacy?: Record<string, unknown>): DpsLook {
    const d = defaultDpsLook();
    const has = typeof v === 'object' && v !== null;
    const src = has ? rec(v) : {};
    const lg = has ? {} : rec(legacy);
    const cols = rec(has ? src.columns : lg.columns);
    const top = rec(has ? src.top : lg.top);
    const font = has ? src.font : lg.fontSize;
    // A saved null bg means "follow the general background"; a missing one takes the default.
    let look: PanelBg | null = d.bg;
    if (has) look = 'bg' in src ? bg(src.bg, null) : d.bg;
    else if (typeof lg.opacity === 'number') look = { color: color(lg.bg, DEFAULT_PANEL), alpha: int(lg.opacity, 35, 0, 100) };
    return {
        font: size(font, d.font),
        fpx: int(src.fpx, d.fpx, 10, 40),
        bg: look,
        columns: {
            dps: bool(cols.dps, d.columns.dps),
            total: bool(cols.total, d.columns.total),
            share: bool(cols.share, d.columns.share),
        },
        top: {
            boss: bool(top.boss, d.top.boss),
            hpPct: bool(top.hpPct, d.top.hpPct),
            hpLeft: bool(top.hpLeft, d.top.hpLeft),
            time: bool(top.time, d.top.time),
            partyDps: bool(top.partyDps, d.top.partyDps),
        },
    };
}
