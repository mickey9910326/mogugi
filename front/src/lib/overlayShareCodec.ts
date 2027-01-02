import { withOldLayouts } from './overlayLegacy';
import { defaultAiVoice, defaultOverlaySettings, isOldSettings, normalizeOverlaySettings, SETTINGS_VERSION, upgradeSettings, type OverlaySettings } from './overlaySettings';
import { itemsToShare, withReadySounds, withSounds } from './overlaySections';
import type { OverlayLayout } from './overlayProtocol';
import { FIXED_FRAMES, layoutOf } from './overlayComponents';
import { sameLayout } from './overlayLayout';
import { deflateToBase64Url, inflateText } from './deflateText';

export const SHARE_PREFIX = 'mogugi-overlay:';
export const SHARE_FORMAT = 1;
export const DISCORD_LIMIT = 2000;

export const MAX_TEXT = 1_048_576;
const MAX_JSON = 2_097_152;
const MAX_RETRIES = 8;

export interface SharePayload { settingsV: number; settings: OverlaySettings; layouts: Record<string, unknown>; /** False: the sender's version had no mechanics yet. */ mechanics?: boolean }
export type ShareError = 'notShare' | 'broken' | 'newer' | 'tooBig';

export const SHARE_ERROR_TEXT: Record<ShareError, string> = {
    notShare: '這不是 mogugi 的 overlay 設定，請確認有從 mogugi-overlay: 開始整段複製',
    broken: '內容不完整，可能少複製了結尾',
    newer: '這份設定來自比較新的 mogugi，請先更新後再匯入',
    tooBig: '內容太大，不像是 overlay 設定',
};

/**
 * What a share string carries of the rules and mechanics: no .wav paths, which belong to the
 * sender's machine, and default mechanics as {} and fixed items left out, to keep the string within Discord's limit.
 */
function shared(s: OverlaySettings) {
    const d = defaultOverlaySettings().mechanics;
    const plain = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    return {
        rules: s.rules.map(r => ({ ...r, sound: undefined })),
        mechanics: {
            ...Object.fromEntries((['safeRoom', 'faith'] as const).map(k => [k, { ...s.mechanics[k], sound: '' }] as const)
                .filter(([k, v]) => !plain(v, d[k])).map(([k, v]) => [k, { ...v, sound: undefined }])),
            ...Object.fromEntries((['rocks', 'orbs'] as const).filter(k => !plain(s.mechanics[k], d[k])).map(k => [k, s.mechanics[k]])),
        },
        ...Object.fromEntries((['ccBoss', 'ccSelf', 'ccParty'] as const).map(k => [k, withSounds(s[k], () => '')])),
        cooldown: withReadySounds(s.cooldown, () => ''),
        burst: { ...s.burst, items: itemsToShare(s.burst, 'burst') },
        misc: { ...s.misc, items: itemsToShare(withSounds(s.misc, () => ''), 'misc') },
    };
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

function fromBase64Url(s: string): Uint8Array {
    let b = s.replace(/-/g, '+').replace(/_/g, '/');
    b += '='.repeat((4 - (b.length % 4)) % 4);
    const bin = atob(b);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

export async function encodeShare(
    settings: OverlaySettings,
    layouts: Partial<Record<string, OverlayLayout>> | undefined,
): Promise<string> {
    const voice: Partial<OverlaySettings['voice']> = { ...settings.voice };
    delete voice.voiceName;
    delete voice.ai;
    delete voice.own;
    const outLayouts: Record<string, OverlayLayout> = {};
    for (const [id, l] of Object.entries(layouts ?? {})) {
        // A frame at its default takes no room in the string; the receiver has the same default.
        if (id !== 'cc' && l && !(FIXED_FRAMES.includes(id) && !l.frame && sameLayout(l, layoutOf(id, {})))) outLayouts[id] = l;
    }
    // A legacy cc record is the BOSS position; carry it as ccBoss since cc itself is not exported.
    if (layouts?.cc && !layouts.ccBoss) outLayouts.ccBoss = layoutOf('ccBoss', layouts);
    const json = JSON.stringify({ settingsV: SETTINGS_VERSION, settings: { ...settings, ...shared(settings), voice, members: [] }, layouts: outLayouts });
    return `${SHARE_PREFIX}${SHARE_FORMAT}:${await deflateToBase64Url(json)}`;
}

const isB64Char = (c: number) =>
    (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 || c === 95;
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x3000;

type Result = { ok: true; payload: SharePayload } | { ok: false; error: ShareError };

async function decodeToken(token: string): Promise<Result> {
    const fail = (error: ShareError): Result => ({ ok: false, error });
    if (!token || token.length % 4 === 1) return fail('broken');
    let root: unknown;
    try {
        root = JSON.parse(await inflateText(fromBase64Url(token), MAX_JSON));
    } catch (e) {
        return fail(e instanceof Error && e.message === 'tooBig' ? 'tooBig' : 'broken');
    }
    if (!isPlain(root)) return fail('broken');
    if (typeof root.settingsV === 'number' && root.settingsV > SETTINGS_VERSION) return fail('newer');

    const known = isPlain(root.settings);
    const old = known && isOldSettings(root.settings);
    let settings = known ? normalizeOverlaySettings(root.settings) : defaultOverlaySettings();
    if (old) settings = upgradeSettings(settings);
    const layouts = isPlain(root.layouts) ? root.layouts : {};
    settings.voice.voiceName = '';
    settings.voice.ai = defaultAiVoice();
    delete settings.voice.own;
    for (const r of settings.rules) r.sound = '';
    for (const k of ['ccBoss', 'ccSelf', 'ccParty', 'misc'] as const) settings[k] = withSounds(settings[k], () => '');
    settings.cooldown = withReadySounds(settings.cooldown, () => '');
    for (const k of ['safeRoom', 'faith'] as const) settings.mechanics[k].sound = '';
    return {
        ok: true,
        payload: {
            settingsV: typeof root.settingsV === 'number' ? root.settingsV : SETTINGS_VERSION,
            settings,
            layouts: old ? withOldLayouts(layouts) : layouts,
            mechanics: known && !old,
        },
    };
}

/** Decodes one prefix occurrence; on 'broken', retries with the token cut at each skipped whitespace. */
async function decodeAt(rest: string): Promise<Result> {
    const m = /^(\d+):/.exec(rest);
    if (!m) return { ok: false, error: 'notShare' };
    if (Number(m[1]) > SHARE_FORMAT) return { ok: false, error: 'newer' };
    if (Number(m[1]) !== SHARE_FORMAT) return { ok: false, error: 'notShare' };

    let token = '';
    const cuts: number[] = [];
    let skipped = false;
    for (let i = m[0].length; i < rest.length; i++) {
        const c = rest.charCodeAt(i);
        if (isSpace(c)) { skipped = true; continue; }
        if (!isB64Char(c)) break;
        if (skipped && token) cuts.push(token.length);
        skipped = false;
        token += rest[i];
    }
    let last: Result = await decodeToken(token);
    if (last.ok || last.error !== 'broken') return last;
    // Cuts are increasing: try the 4 shortest (trailing chatter), then the 4 longest.
    const picks = new Set([...cuts.slice(0, 4), ...cuts.slice(-4).reverse()]);
    for (const cut of picks) {
        last = await decodeToken(token.slice(0, cut));
        if (last.ok || last.error !== 'broken') return last;
    }
    return { ok: false, error: 'broken' };
}

const ERROR_RANK: Record<ShareError, number> = { notShare: 0, broken: 1, tooBig: 2, newer: 3 };

export async function decodeShare(text: string): Promise<Result> {
    if (text.length > MAX_TEXT) return { ok: false, error: 'tooBig' };
    let best: ShareError = 'notShare';
    // Chatter may mention the prefix first, so try the last occurrence first.
    let tries = 0;
    for (let at = text.lastIndexOf(SHARE_PREFIX); at >= 0 && tries < MAX_RETRIES; at = at > 0 ? text.lastIndexOf(SHARE_PREFIX, at - 1) : -1) {
        tries++;
        const r = await decodeAt(text.slice(at + SHARE_PREFIX.length));
        if (r.ok) return r;
        if (ERROR_RANK[r.error] > ERROR_RANK[best]) best = r.error;
    }
    return { ok: false, error: best };
}

export function shareFileName(d: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `mogugi-overlay-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.txt`;
}
