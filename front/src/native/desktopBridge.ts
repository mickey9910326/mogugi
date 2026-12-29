// lib/desktopBridge for the native build: the host passes each event to every script and to the backend.
import { onHost } from './prelude';

type Handler = (data: unknown) => void;
const handlers = new Map<string, Set<Handler>>();
onHost('event', (name, json) => {
    for (const h of [...handlers.get(name) ?? []]) h(json ? JSON.parse(json) : undefined);
});

export async function onDesktopEvent(name: string, cb: Handler): Promise<(() => void) | undefined> {
    let set = handlers.get(name);
    if (!set) handlers.set(name, set = new Set());
    set.add(cb);
    return () => { set.delete(cb); };
}
export async function emitDesktop(name: string, data?: unknown): Promise<void> {
    __host.emit(name, JSON.stringify(data) ?? '');
}
export async function desktopWindow() { return undefined; }
export async function initDesktop(): Promise<void> {}
