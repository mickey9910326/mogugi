/** What native/src/engine.rs gives the scripts; everything crosses as text. */
interface NativeHost {
    /** 'main' or 'overlay'. */
    readonly role: string;
    readonly port: number;
    /** Newest value of a view channel; the window may skip older ones. */
    send(channel: string, json: string): void;
    /** A one-off message that is never skipped. */
    emit(name: string, json: string): void;
    log(level: string, text: string): void;
    http(id: number, method: string, path: string, headers: string, body: string): void;
    wsOpen(id: number, url: string): void;
    wsClose(id: number): void;
    /** Rows of a read-only query on the game database, as JSON. */
    sql(sql: string, params: string): string;
    /** Order of two texts in Traditional Chinese: -1, 0 or 1. */
    compare(a: string, b: string): number;
    /** Raw deflate, base64 in and out; inflate fails past `max` bytes. */
    deflate(b64: string): string;
    inflate(b64: string, max: number): string;
    speak(text: string, rate: number, volume: number): void;
    speakStop(): void;
}
declare const __host: NativeHost;
