// The default layouts of v0.8.2 that changed since; oldOverlayDefaults in internal/app/appConfig.go has the same.
import type { OverlayLayout } from './overlayProtocol';

const OLD_LAYOUTS: Record<string, OverlayLayout> = {
    ccBoss: { enabled: false, anchor: 'tl', x: 249, y: 107, width: 300, maxRows: 1 },
    ccSelf: { enabled: true, anchor: 'tl', x: 249, y: 232, width: 300, maxRows: 1 },
    ccParty: {
        enabled: true, anchor: 'bl', x: 26, y: -175, width: 300, maxRows: 8,
        order: ['680', '192', '193', '1225', '1150', '1121', '63', '476', '1120', '1122'],
    },
    burst: { enabled: false, anchor: 'tr', x: -966, y: 122, width: 120, maxRows: 1, order: ['900206', '516'] },
    misc: { enabled: true, anchor: 'center', x: 0, y: -309, width: 123, maxRows: 1 },
    alerts: { enabled: false, anchor: 'tr', x: -765, y: 33, width: 320, maxRows: 4 },
};

/** The layouts as their sender saw them: one left alone was not stored. */
export function withOldLayouts<T>(layouts: Record<string, T>): Record<string, T | OverlayLayout> {
    const out: Record<string, T | OverlayLayout> = { ...structuredClone(OLD_LAYOUTS), ...layouts };
    // The older single CC frame is where ccBoss goes.
    if (layouts.cc && !layouts.ccBoss) delete out.ccBoss;
    return out;
}
