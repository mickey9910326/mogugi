// The native build swaps in src/native/openExternal.ts, which hands the URL to the OS browser.
export function openExternal(url: string): void {
    window.open(url, '_blank', 'noopener');
}
