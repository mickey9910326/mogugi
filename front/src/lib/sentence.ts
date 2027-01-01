// The sentence of a reminder: the player's words, with {…} that are filled in as it is told.
export const TOKENS = ['名字', 'CC', '技能', '秒', '次數'] as const;
export type Token = typeof TOKENS[number];
/** What to put for each; one that is not named here stays as it was typed. */
export type Fill = Partial<Record<Token, string>>;
export interface Part { text: string; filled: boolean }

const MARK = new RegExp(`\\{(${TOKENS.join('|')})\\}`);

export function sentenceParts(tpl: string, fill: Fill): Part[] {
    // split() puts what the group caught at every other place.
    return tpl.split(MARK).map((x, i): Part => {
        const put = i % 2 ? fill[x as Token] : undefined;
        return put === undefined ? { text: i % 2 ? `{${x}}` : x, filled: false } : { text: put, filled: true };
    }).filter(p => p.text);
}
export const partsText = (parts: readonly Part[]): string => parts.map(p => p.text).join('');

export const utf8Size = (s: string): number =>
    [...s].reduce((sum, c) => { const n = c.codePointAt(0)!; return sum + (n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4); }, 0);

/** Puts `add` in the place of the bytes `from` to `to`, as the text boxes of the window count; at the end for -1. */
export function insertAt(text: string, from: number, to: number, add: string): string {
    if (from < 0) return text + add;
    let at = 0, before = '', after = '';
    for (const c of text) {
        if (at < from) before += c;
        else if (at >= to) after += c;
        at += utf8Size(c);
    }
    return before + add + after;
}
