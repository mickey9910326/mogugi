// The few browser features the shared code uses, on top of native/src/engine.rs.
// Imported first, so every other module finds them.

import { version } from '../../package.json';
import { spend } from './load';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.self = globalThis;
g.location = {
    hostname: 'mogugi.native', host: `127.0.0.1:${__host.port}`, protocol: 'http:',
    href: 'http://mogugi.native/', search: `?wsPort=${__host.port}`,
};

const text = (v: unknown): string => {
    if (v instanceof Error) return `${v.message}\n${v.stack ?? ''}`;
    if (typeof v === 'string') return v;
    try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};
const logger = (level: string) => (...a: unknown[]) => __host.log(level, a.map(text).join(' '));
g.console = { log: () => {}, debug: () => {}, info: logger('info'), warn: logger('warn'), error: logger('error') };

// --- timers ---
interface Timer { at: number; every: number; run: () => void }
const timers = new Map<number, Timer>();
let timerId = 0;
const addTimer = (run: () => void, ms: number, every: number) => {
    timers.set(++timerId, { at: Date.now() + Math.max(0, ms || 0), every, run });
    return timerId;
};
g.setTimeout = (f: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => addTimer(() => f(...a), ms, 0);
g.setInterval = (f: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => addTimer(() => f(...a), ms, Math.max(4, ms));
g.clearTimeout = g.clearInterval = (id: number) => { timers.delete(id); };
g.requestAnimationFrame = (f: (t: number) => void) => addTimer(() => f(Date.now()), 16, 0);
g.cancelAnimationFrame = g.clearTimeout;
g.queueMicrotask = (f: () => void) => { void Promise.resolve().then(f); };
const startedAt = Date.now();
g.performance = { now: () => Date.now() - startedAt };

const guarded = (f: () => void) => { try { f(); } catch (e) { console.error(e); } };

function runTimers() {
    const now = Date.now();
    for (const [id, t] of [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at)) {
        if (!timers.has(id)) continue;
        if (t.every) t.at = Math.max(t.at + t.every, now); else timers.delete(id);
        spend(() => guarded(t.run));
    }
}
function untilNextTimer(): number {
    let at = Infinity;
    for (const t of timers.values()) at = Math.min(at, t.at);
    return at === Infinity ? -1 : Math.max(0, at - Date.now());
}

// --- events ---
type Listener = ((e: unknown) => void) | { handleEvent(e: unknown): void };
class NativeEventTarget {
    private on = new Map<string, Set<Listener>>();
    addEventListener(type: string, l: Listener) {
        let set = this.on.get(type);
        if (!set) this.on.set(type, set = new Set());
        set.add(l);
    }
    removeEventListener(type: string, l: Listener) { this.on.get(type)?.delete(l); }
    dispatchEvent(e: { type: string }): boolean {
        for (const l of this.on.get(e.type) ?? []) guarded(() => { if (typeof l === 'function') l(e); else l.handleEvent(e); });
        return true;
    }
}
class NativeEvent { constructor(public type: string) {} }
class NativeCustomEvent extends NativeEvent {
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) { super(type); this.detail = init?.detail; }
}
g.EventTarget = NativeEventTarget;
g.Event = NativeEvent;
g.CustomEvent = NativeCustomEvent;
const page = new NativeEventTarget();
g.addEventListener = page.addEventListener.bind(page);
g.removeEventListener = page.removeEventListener.bind(page);
g.dispatchEvent = page.dispatchEvent.bind(page);

// --- URL query strings ---
const decode = (s: string) => decodeURIComponent(s.replace(/\+/g, ' '));
class NativeSearchParams {
    private list: [string, string][] = [];
    constructor(init: string | Record<string, unknown> | [string, unknown][] = '') {
        if (typeof init === 'string') {
            for (const p of init.replace(/^\?/, '').split('&')) {
                if (!p) continue;
                const i = p.indexOf('=');
                this.list.push(i < 0 ? [decode(p), ''] : [decode(p.slice(0, i)), decode(p.slice(i + 1))]);
            }
        } else for (const [k, v] of Array.isArray(init) ? init : Object.entries(init)) this.list.push([k, String(v)]);
    }
    get(k: string) { return this.list.find(e => e[0] === k)?.[1] ?? null; }
    has(k: string) { return this.list.some(e => e[0] === k); }
    set(k: string, v: unknown) { this.delete(k); this.append(k, v); }
    append(k: string, v: unknown) { this.list.push([k, String(v)]); }
    delete(k: string) { this.list = this.list.filter(e => e[0] !== k); }
    toString() { return this.list.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'); }
}
g.URLSearchParams = NativeSearchParams;

// --- fetch ---
class NativeResponse {
    readonly ok: boolean;
    constructor(readonly status: number, private readonly body: string) { this.ok = status >= 200 && status < 300; }
    async text() { return this.body; }
    async json() { return JSON.parse(this.body); }
}
const requests = new Map<number, { done: (r: unknown) => void; fail: (e: Error) => void }>();
let requestId = 0;
interface Init { method?: string; headers?: Record<string, string>; body?: string }
g.fetch = (url: string, init: Init = {}) => new Promise((done, fail) => {
    requests.set(++requestId, { done, fail });
    __host.http(requestId, init.method ?? 'GET', url.startsWith('/') ? url : `/${url}`, JSON.stringify(init.headers ?? {}), init.body ?? '');
});

// --- WebSocket ---
const sockets = new Map<number, NativeWebSocket>();
let socketId = 0;
class NativeWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 3;
    readyState = 0;
    onopen?: () => void;
    onmessage?: (e: { data: string }) => void;
    onerror?: (e: unknown) => void;
    onclose?: (e: unknown) => void;
    private id = ++socketId;
    constructor(url: string) {
        sockets.set(this.id, this);
        __host.wsOpen(this.id, url);
    }
    close() { __host.wsClose(this.id); this.closed(); }
    closed() {
        if (!sockets.delete(this.id)) return;
        this.readyState = NativeWebSocket.CLOSED;
        this.onclose?.({ type: 'close' });
    }
}
g.WebSocket = NativeWebSocket;

// --- texts and numbers ---
// The engine has no Intl; only these forms are used.
Number.prototype.toLocaleString = function (this: number, _l?: unknown, o?: { minimumFractionDigits?: number; maximumFractionDigits?: number }) {
    const max = Math.max(o?.maximumFractionDigits ?? 3, o?.minimumFractionDigits ?? 0);
    let [int, frac = ''] = Math.abs(this).toFixed(max).split('.');
    while (frac.length > (o?.minimumFractionDigits ?? 0) && frac.endsWith('0')) frac = frac.slice(0, -1);
    int = int.replace(/\B(?=(\d{3})+$)/g, ',');
    const body = frac ? `${int}.${frac}` : int;
    return this < 0 && /[1-9]/.test(body) ? `-${body}` : body;
} as typeof Number.prototype.toLocaleString;
Date.prototype.toLocaleTimeString = function (this: Date) {
    const h = this.getHours(), p = (n: number) => String(n).padStart(2, '0');
    return `${h < 12 ? '上午' : '下午'}${h % 12 || 12}:${p(this.getMinutes())}:${p(this.getSeconds())}`;
};
String.prototype.localeCompare = function (this: string, other: string) { return __host.compare(String(this), String(other)); };
g.Intl = { Collator: class { compare = (a: string, b: string) => __host.compare(a, b); } };

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
g.btoa = (s: string) => {
    let out = '';
    for (let i = 0; i < s.length; i += 3) {
        const n = (s.charCodeAt(i) << 16) | ((s.charCodeAt(i + 1) || 0) << 8) | (s.charCodeAt(i + 2) || 0);
        out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < s.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < s.length ? B64[n & 63] : '=');
    }
    return out;
};
g.atob = (s: string) => {
    const t = s.replace(/[\t\n\f\r ]/g, '').replace(/={1,2}$/, '');
    if (t.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(t)) throw new Error('invalid base64');
    let out = '', bits = 0, n = 0;
    for (const c of t) {
        n = (n << 6) | B64.indexOf(c);
        bits += 6;
        if (bits >= 8) { bits -= 8; out += String.fromCharCode((n >> bits) & 255); }
    }
    return out;
};
class NativeTextEncoder {
    encode(s: string): Uint8Array {
        const bin = unescape(encodeURIComponent(s.toWellFormed()));
        return Uint8Array.from(bin, c => c.charCodeAt(0));
    }
}
class NativeTextDecoder {
    decode(b: Uint8Array): string {
        let bin = '';
        for (let i = 0; i < b.length; i += 4096) bin += String.fromCharCode(...b.subarray(i, i + 4096));
        return decodeURIComponent(escape(bin)); // throws on invalid UTF-8, as { fatal: true } does
    }
}
g.TextEncoder = NativeTextEncoder;
g.TextDecoder = NativeTextDecoder;
// Only plain data is cloned.
g.structuredClone = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
g.navigator = { clipboard: { writeText: async (t: string) => { __host.emit('host:copy', JSON.stringify(t)); } } };
g.crypto = { randomUUID: () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)) };

// --- speech ---
class NativeUtterance {
    voice?: { name: string };
    rate = 1;
    volume = 1;
    /** Absolute path of a .wav played instead of the text; '' means none. */
    sound = '';
    onend?: () => void;
    onerror?: () => void;
    constructor(public text: string) {}
}
g.SpeechSynthesisUtterance = NativeUtterance;
const speaking = new Map<number, NativeUtterance>();
let speechId = 0;
let voices: { name: string; lang: string; gender: string }[] | null = null;
g.speechSynthesis = {
    getVoices: () => (voices ??= JSON.parse(__host.voices())),
    speak(u: NativeUtterance) {
        speaking.set(++speechId, u);
        __host.speak(speechId, u.text, u.voice?.name ?? '', u.rate, u.volume, u.sound);
    },
    cancel() { speaking.clear(); __host.speakStop(); },
    addEventListener() {},
    removeEventListener() {},
};

// --- messages from the host ---
type Handler = (a: string, b: string) => void;
const handlers: Record<string, Handler> = {
    timer: () => {},
    http: (id, rest) => {
        const r = requests.get(+id);
        requests.delete(+id);
        const i = rest.indexOf('\n');
        const status = +rest.slice(0, i);
        if (status) r?.done(new NativeResponse(status, rest.slice(i + 1)));
        else r?.fail(new TypeError(rest.slice(i + 1)));
    },
    wsOpen: id => {
        const s = sockets.get(+id);
        if (s) { s.readyState = NativeWebSocket.OPEN; s.onopen?.(); }
    },
    wsText: (id, data) => sockets.get(+id)?.onmessage?.({ data }),
    wsClosed: id => sockets.get(+id)?.closed(),
    spoken: id => {
        const u = speaking.get(+id);
        speaking.delete(+id);
        u?.onend?.();
    },
};

/** Handles host messages of one kind; `a` and `b` are its two texts. */
export function onHost(kind: string, f: Handler): void {
    handlers[kind] = f;
    const waiting = early.filter(e => e[0] === kind);
    early = early.filter(e => e[0] !== kind);
    for (const [, x, y] of waiting) f(x, y);
}
/** Messages that came before their handler, as the scripts load their data first. */
let early: [string, string, string][] = [];

g.__on = (kind: string, a: string, b: string) => {
    if (handlers[kind]) guarded(() => handlers[kind](a, b));
    else early.push([kind, a, b]);
    runTimers();
};
g.__next = untilNextTimer;

// --- the app version, which vite defines for the web UI ---
g.__APP_VERSION__ = version;
