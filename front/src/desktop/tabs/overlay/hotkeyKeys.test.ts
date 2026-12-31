import { describe, it, expect } from 'vitest';
import { hotkeyKey, slintKey } from './hotkeyKeys';

const press = (text: string, ctrl = false, alt = false, shift = false) => hotkeyKey(slintKey(text, ctrl, alt, shift, false));

describe('a key from the native window', () => {
    it('names letters, digits and function keys like the DOM does', () => {
        expect(press('l', true, true)).toEqual({ do: 'set', hotkey: 'Ctrl+Alt+L' });
        expect(press('\u000c', true)).toEqual({ do: 'set', hotkey: 'Ctrl+L' });
        expect(press('!', true, false, true)).toEqual({ do: 'set', hotkey: 'Ctrl+Shift+1' });
        expect(press('\uF70F', false, true)).toEqual({ do: 'set', hotkey: 'Alt+F12' });
    });
    it('waits for modifiers, cancels on Escape, leaves on Tab and refuses the rest', () => {
        expect(press('\u0011', true)).toEqual({ do: 'wait' });
        expect(press('\u001b')).toEqual({ do: 'cancel' });
        expect(press('\t')).toEqual({ do: 'leave' });
        expect(press('a')).toEqual({ do: 'invalid' });
    });
});
