// lib/deflateText for the native build.
import { bytesToBase64 } from './base64';

export async function deflateToBase64Url(text: string): Promise<string> {
    return __host.deflate(bytesToBase64(new TextEncoder().encode(text)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Inflates to text, throwing 'tooBig' past the limit and anything else on corrupt data. */
export async function inflateText(bytes: Uint8Array, max: number): Promise<string> {
    const bin = atob(__host.inflate(bytesToBase64(bytes), max));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
