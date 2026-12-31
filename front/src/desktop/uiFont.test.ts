import { describe, expect, it } from 'vitest';
import { loadSetting } from '@/lib/settingsStorage';
import { FONT_SIZES, isFontSize, setUiFontSize, uiFontSize } from './uiFont';

describe('the size of the text', () => {
    it('starts at the size of the old windows, which is one of the recommended ones', () => {
        expect(uiFontSize.value).toBe(13);
        expect(FONT_SIZES.map(s => s.px)).toContain(13);
        expect(FONT_SIZES.every(s => isFontSize(s.px))).toBe(true);
    });

    it('keeps to whole pixels between 10 and 20 and saves the choice', () => {
        setUiFontSize(17);
        expect([uiFontSize.value, loadSetting('fontSize', 0, isFontSize)]).toEqual([17, 17]);
        setUiFontSize(21);
        setUiFontSize(9);
        setUiFontSize(12.5);
        expect(uiFontSize.value).toBe(17);
        setUiFontSize(13);
    });
});
