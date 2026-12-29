// lib/openExternal for the native build: the window process opens the default browser.
export function openExternal(url: string): void { __host.emit('host:open-url', JSON.stringify(url)); }
