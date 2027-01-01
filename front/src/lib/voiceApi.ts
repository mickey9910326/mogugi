// The voice models of the backend: it makes the .wav files the reminders play.
import { LicenseRequiredError } from './configApi';
import type { VoicePick } from './overlaySettings';

/** `size` of the download, `disk` once unpacked; in bytes. */
export interface VoiceModelStatus { id: string; state: 'missing' | 'downloading' | 'unpacking' | 'ready'; got: number; size: number; disk: number; error?: string }
/** `ready` of `total` files of the overlay exist; `windows` sentences have a word the model cannot read. */
export interface VoiceStatus { models: VoiceModelStatus[]; ready: number; total: number; windows: number; working: boolean; held: boolean; error?: string; space: VoiceSpace }
/** Bytes on disk, and the number of files made. */
export interface VoiceSpace { clips: number; clipBytes: number; models: number; runtime: number }
/** A sentence to be made. `rate`: its own speed. `auto`: without the player asking. */
export interface VoiceText { text: string; rate?: number; auto?: boolean }
/** `file`: '' while there is none. `windows`: the model cannot read it. */
export interface VoiceClip { file: string; windows?: boolean }
/** `clips`: one for each sentence, in order. `left`: files still to make. `ready`: the model is there to make them. */
export interface VoiceClips { clips: VoiceClip[]; left: number; ready: boolean }

async function answer<T>(r: Response): Promise<T> {
    if (r.status === 403) throw new LicenseRequiredError();
    const d = await r.json().catch(() => ({})) as T & { error?: string };
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
}

export const getVoiceStatus = async (): Promise<VoiceStatus> => answer(await fetch('/api/voice'));
export const postVoice = async (action: 'download' | 'delete' | 'clear', model = ''): Promise<VoiceStatus> =>
    answer(await fetch(`/api/voice/${action}?model=${encodeURIComponent(model)}`, { method: 'POST' }));

const post = (path: string, body: unknown) =>
    fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Makes `lines`, with `all` every sentence of the overlay; `again` also those there already. */
export const generateVoice = async (v: VoicePick, lines: VoiceText[], o: { all?: boolean; again?: boolean }): Promise<VoiceStatus> =>
    answer(await post('/api/voice/generate', { ...v, ...o, lines }));

/** Names the files that exist. For the overlay only the `auto` ones are made, and none during `hold`; `look` makes none. */
export async function prepareVoice(who: 'overlay' | 'settings' | 'look', v: VoicePick, lines: VoiceText[], hold = false): Promise<VoiceClips> {
    return answer(await post('/api/voice/prepare', { who, lines, hold, ...v }));
}
