// Links the shared logic to the windows: views go out as JSON, user actions come in.
import { effect, getCurrentScope, nextTick, onScopeDispose, stop } from 'vue';
import { restUntil, spend } from './load';
import { onHost } from './prelude';

/** A view is sent at most this often; a user action sends it at once. */
const SEND_MS = 200;

interface Publisher { active: () => boolean; dirty: boolean; run: () => void }
const publishers = new Set<Publisher>();

/** Sends what `make` returns whenever it changes, while `active`. Call it inside a scope. */
export function publish(channel: string, make: () => unknown, o: { active?: () => boolean; every?: number } = {}): void {
    const every = o.every ?? SEND_MS;
    let last: string | undefined;
    let at = 0;
    let timer: ReturnType<typeof setTimeout> | 0 = 0;
    const p: Publisher = { active: o.active ?? (() => true), dirty: true, run: () => {} };
    const e = effect(() => {
        const json = JSON.stringify(make()) ?? 'null';
        if (json === last) return;
        last = json;
        __host.send(channel, json);
    }, {
        lazy: true,
        scheduler: () => {
            p.dirty = true;
            if (timer || !p.active()) return;
            timer = setTimeout(p.run, Math.max(0, Math.max(at + every, every && restUntil()) - Date.now()));
        },
    } as never);
    p.run = () => {
        clearTimeout(timer);
        timer = 0;
        if (!p.dirty || !p.active()) return;
        p.dirty = false;
        at = Date.now();
        try { spend(e); } catch (err) { console.error(channel, err); }
    };
    publishers.add(p);
    p.run();
    onScopeDispose(() => { clearTimeout(timer); publishers.delete(p); stop(e); });
}

/** Sends every view that waits; after a user action, or when a view comes back on screen. */
export function sendPending(): void { for (const p of publishers) p.run(); }

const actions = new Map<string, (arg: never) => unknown>();

/** Names what the windows can ask for, until the scope ends; the argument is the JSON they send. */
export function onAction(name: string, f: (arg: never) => unknown): void {
    if (actions.has(name)) throw new Error(`duplicate action ${name}`);
    actions.set(name, f);
    if (getCurrentScope()) onScopeDispose(() => { actions.delete(name); });
}
export function onActions(prefix: string, map: Record<string, (arg: never) => unknown>): void {
    for (const [k, f] of Object.entries(map)) onAction(`${prefix}.${k}`, f);
}

onHost('action', (name, json) => {
    const f = actions.get(name);
    if (!f) { console.error('no such action', name); return; }
    const r = f((json ? JSON.parse(json) : undefined) as never);
    if (r instanceof Promise) r.then(() => nextTick(sendPending), e => console.error(name, e));
    void nextTick(sendPending);
});
