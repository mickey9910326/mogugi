// Stands in for 'vue' in the native build: the same reactivity, no renderer.
/* eslint-disable vue/prefer-import-from-vue -- 'vue' is this file */
import {
    effectScope, getCurrentScope, onScopeDispose, watch as baseWatch,
    type EffectScope, type WatchHandle, type WatchOptions as BaseOptions,
} from '@vue/reactivity';

export * from '@vue/reactivity';

const queue = new Set<() => void>();
let flushing: Promise<void> | null = null;

function flush() {
    // A job may queue others; a cycle is cut like Vue cuts one.
    for (let round = 0; queue.size && round < 100; round++) {
        const jobs = [...queue];
        queue.clear();
        for (const j of jobs) {
            try { j(); } catch (e) { console.error(e); }
        }
    }
    flushing = null;
}

function enqueue(job: () => void) {
    queue.add(job);
    flushing ??= Promise.resolve().then(flush);
}

/** Resolves once every queued watcher ran. */
export const nextTick = (f?: () => void): Promise<void> => (flushing ?? Promise.resolve()).then(f);

type Options = { immediate?: boolean; deep?: boolean | number; once?: boolean; flush?: 'pre' | 'post' | 'sync' };

function run(source: unknown, cb: unknown, o: Options = {}): WatchHandle {
    const base: BaseOptions = { immediate: o.immediate, deep: o.deep, once: o.once };
    if (o.flush !== 'sync') base.scheduler = (job, first) => { if (first) job(); else enqueue(job); };
    return baseWatch(source as never, cb as never, base);
}
export const watch = run;
export const watchEffect = (f: unknown, o?: Options) => run(f, null, o);

// --- component hooks, for composables shared with the web UI ---
let mounting: (() => void)[] | null = null;
export function onMounted(f: () => void) { if (mounting) mounting.push(f); else f(); }
export function onBeforeUnmount(f: () => void) { if (getCurrentScope()) onScopeDispose(f); }
export const onUnmounted = onBeforeUnmount;
export function onActivated() {}
export function onDeactivated() {}

const provided = new Map<unknown, unknown>();
export function provide(key: unknown, value: unknown) { provided.set(key, value); }
export function inject<T>(key: unknown, fallback?: T): T { return (provided.has(key) ? provided.get(key) : fallback) as T; }

/** Runs a composable as a component's setup would; stop() is its unmount. */
export function mount<T>(setup: () => T): { value: T; scope: EffectScope } {
    const scope = effectScope(true);
    const hooks: (() => void)[] = [];
    const before = mounting;
    mounting = hooks;
    let value!: T;
    try { scope.run(() => { value = setup(); }); } finally { mounting = before; }
    scope.run(() => { for (const h of hooks) h(); });
    return { value, scope };
}
