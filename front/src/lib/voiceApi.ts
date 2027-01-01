// The voice models of the backend: it makes the .wav files the reminders play.
import { LicenseRequiredError } from './configApi';
import type { VoiceSettings } from './overlaySettings';

export interface VoiceModelStatus { id: string; state: 'missing' | 'downloading' | 'unpacking' | 'ready'; got: number; size: number; error?: string }
export interface VoiceStatus { models: VoiceModelStatus[]; ready: number; total: number; working: boolean; held: boolean; error?: string }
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

/** Names the files that exist and has the others made; `hold` makes none now. */
export async function prepareVoice(who: 'overlay' | 'settings', v: VoiceSettings, texts: string[], hold = false): Promise<VoiceClips> {
    return answer(await fetch('/api/voice/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            who, texts, hold, model: v.ai.model, sid: v.ai.model === 'kokoro' ? v.ai.sid : 0, pitch: v.ai.pitch, rate: v.rate,
        }),
    }));
}
