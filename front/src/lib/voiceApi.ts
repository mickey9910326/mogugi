// The voice models of the backend: it makes the .wav files the reminders play.
import { LicenseRequiredError } from './configApi';
import type { VoicePick } from './overlaySettings';

export interface VoiceModelStatus { id: string; state: 'missing' | 'downloading' | 'unpacking' | 'ready'; got: number; size: number; error?: string }
export interface VoiceStatus { models: VoiceModelStatus[]; ready: number; total: number; working: boolean; held: boolean; error?: string; space: VoiceSpace }
/** Bytes on disk, and the number of files made. */
export interface VoiceSpace { clips: number; clipBytes: number; models: number; runtime: number }
/** `clips`: files by text. `left`: texts without one yet. `ready`: the model is there to make them. */
export interface VoiceClips { clips: Record<string, string>; left: number; ready: boolean }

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

/** Makes the missing sentences of the overlay; `again` all of them. */
export const generateVoice = async (v: VoicePick, again: boolean): Promise<VoiceStatus> =>
    answer(await post(`/api/voice/generate${again ? '?again=1' : ''}`, v));

/** Names the files that exist. For the overlay only those of `auto` are made, and none during `hold`; `look` makes none. */
export async function prepareVoice(who: 'overlay' | 'settings' | 'look', v: VoicePick, texts: string[], hold = false, auto: string[] = []): Promise<VoiceClips> {
    return answer(await post('/api/voice/prepare', { who, texts, hold, auto, ...v }));
}
