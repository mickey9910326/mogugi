// The one context menu: shared code opens it with items, the window draws it.
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import { onActions, publish } from './view';

export function startMenus(): void {
    const { state, close } = useContextMenu();
    publish('menu', () => (state.open ? {
        x: state.x, y: state.y,
        items: state.items.map(i => (i === 'divider' ? { divider: true }
            : { label: i.label, icon: i.icon ?? '', disabled: !!i.disabled, danger: !!i.danger })),
    } : null), { every: 0 });
    onActions('menu', {
        close,
        pick: (n: number) => {
            const it = state.items[n];
            close();
            if (it && it !== 'divider' && !it.disabled) it.action();
        },
    });
}

/** A pointer position from the window, as the mouse event the shared code expects. */
export function at(p: { x: number; y: number }): MouseEvent {
    return { clientX: p.x, clientY: p.y, preventDefault() {}, stopPropagation() {} } as MouseEvent;
}
