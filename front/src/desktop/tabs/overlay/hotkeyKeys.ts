import { keyEventToHotkey } from '@/lib/hotkey';

const MODIFIERS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'];
type KeyEv = Parameters<typeof keyEventToHotkey>[0];
export type HotkeyKey =
    | { do: 'leave' } | { do: 'cancel' } | { do: 'wait' } | { do: 'invalid' } | { do: 'set'; hotkey: string };

export const HOTKEY_INVALID = '需包含 Ctrl 或 Alt，加上英數字或 F1–F12';

/** What a keydown does while a hotkey is being recorded; 'leave' lets the key move the focus. */
export function hotkeyKey(e: KeyEv): HotkeyKey {
    // A bare Tab is navigation, never a hotkey; let focus move on.
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) return { do: 'leave' };
    if (e.key === 'Escape') return { do: 'cancel' };
    if (MODIFIERS.includes(e.key)) return { do: 'wait' };
    const hotkey = keyEventToHotkey(e);
    return hotkey ? { do: 'set', hotkey } : { do: 'invalid' };
}

/** The DOM event of a key as Slint reports it: a character, which Shift may have changed. */
export function slintKey(text: string, ctrl: boolean, alt: boolean, shift: boolean, meta: boolean): KeyEv {
    const c = text.codePointAt(0) ?? 0;
    const modifier = (c >= 0x10 && c <= 0x13) || (c >= 0x15 && c <= 0x18);
    const letter = ctrl && c >= 1 && c <= 26 && c !== 9 ? String.fromCharCode(64 + c) : text.toUpperCase();
    const shifted = text.length === 1 ? ')!@#$%^&*('.indexOf(text) : -1;
    const code = c >= 0xf704 && c <= 0xf70f ? `F${c - 0xf703}`
        : /^[A-Z]$/.test(letter) ? `Key${letter}` : /^[0-9]$/.test(text) ? `Digit${text}`
            : shifted >= 0 ? `Digit${shifted}` : '';
    const key = c === 9 ? 'Tab' : c === 27 ? 'Escape' : modifier ? 'Control' : text;
    return { key, code, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta };
}
