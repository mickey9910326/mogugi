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
    /** The width of a text at a size of 1 px. */
    textWidth(text: string, bold: boolean, mono: boolean): number;
    /** How far down `mono` texts go to stand level with Chinese, at 1 px. */
    figureDrop(): number;
    /** Names of the installed fonts with Traditional Chinese, as JSON. */
    fonts(): string;
    /** Names, languages and genders of the installed voices, as JSON. */
    voices(): string;
    /** Speaks, or plays the .wav `sound`, after what is waiting; the message 'spoken' tells the end. */
    speak(id: number, text: string, voice: string, rate: number, volume: number, sound: string): void;
    speakStop(): void;
}
declare const __host: NativeHost;
