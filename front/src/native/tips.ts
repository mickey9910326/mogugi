// Tooltips whose text is only worked out when the pointer asks for it.
import { getCurrentScope, onScopeDispose } from 'vue';
import { onAction } from './view';

const sources = new Map<string, (arg: string) => string>();

/** Answers tooltip keys of the form `name:arg`. */
export function tipSource(name: string, f: (arg: string) => string): void {
    sources.set(name, f);
    if (getCurrentScope()) onScopeDispose(() => { sources.delete(name); });
}

/** Answers one window; a chart window names its sources, actions and views with a prefix. */
export function answerTips(prefix = ''): void {
    onAction(`${prefix}tip.ask`, (key: string) => {
        const i = key.indexOf(':');
        const text = sources.get(prefix + key.slice(0, i))?.(key.slice(i + 1)) ?? '';
        __host.send(`${prefix}tip`, JSON.stringify({ key, text }));
    });
}
answerTips();
