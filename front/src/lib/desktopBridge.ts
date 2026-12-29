// A browser has no desktop host; the native build swaps in src/native/desktopBridge.ts.
export async function onDesktopEvent(_name: string, _cb: (data: unknown) => void): Promise<(() => void) | undefined> {
  return undefined;
}

export async function emitDesktop(_name: string, _data?: unknown): Promise<void> {}
