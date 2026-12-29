// Tooltips whose text is only worked out when the pointer asks for it.
import { onAction } from './view';

const sources = new Map<string, (arg: string) => string>();

/** Answers tooltip keys of the form `name:arg`. */
export function tipSource(name: string, f: (arg: string) => string): void { sources.set(name, f); }

onAction('tip.ask', (key: string) => {
    const i = key.indexOf(':');
    const text = sources.get(key.slice(0, i))?.(key.slice(i + 1)) ?? '';
    __host.send('tip', JSON.stringify({ key, text }));
});
