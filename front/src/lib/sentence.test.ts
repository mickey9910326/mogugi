import { describe, expect, it } from 'vitest';
import { insertAt, partsText, sentenceParts, utf8Size } from './sentence';

describe('sentenceParts', () => {
    it('marks what was filled in', () => {
        expect(sentenceParts('{CC} 剩 {秒} 秒', { CC: '序曲', 秒: '30' })).toEqual([
            { text: '序曲', filled: true }, { text: ' 剩 ', filled: false }, { text: '30', filled: true }, { text: ' 秒', filled: false },
        ]);
    });
    it('leaves an unknown {…} as typed, and drops an empty one', () => {
        expect(partsText(sentenceParts('{名字}{技能}{別的}{CC}', { 名字: '甲', CC: '' }))).toBe('甲{技能}{別的}');
    });
    it('does not fill a name that looks like a {…}', () => {
        expect(partsText(sentenceParts('{名字}', { 名字: '{CC}', CC: 'x' }))).toBe('{CC}');
    });
});

describe('insertAt', () => {
    it.each([
        ['at the end without a cursor', -1, -1, '剩 秒{秒}'],
        ['between Chinese characters', 4, 4, '剩 {秒}秒'],
        ['over the selection', 0, 4, '{秒}秒'],
    ])('%s', (_n, from, to, out) => expect(insertAt('剩 秒', from, to, '{秒}')).toBe(out));
    it('counts bytes', () => expect(utf8Size('{名字}a😀')).toBe(13));
});
