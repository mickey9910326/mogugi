/** '#rrggbb' as the number the windows take; anything else is grey. */
export function rgb(css: string | undefined): number {
    const m = /^#([0-9a-f]{6})$/i.exec(css ?? '');
    return m ? parseInt(m[1], 16) : 0x808080;
}
