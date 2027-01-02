// The v0.8.2 defaults that changed since. The layouts are also in internal/app/appConfig.go, as oldOverlayDefaults.
import type { OverlayLayout } from './overlayProtocol';

const look = {
    size: 'm', px: 36, text: 'm', tpx: 12, names: 'label', dim: 40, bg: null, title: false, titleText: '', arrange: 'flow', gap: 'keep',
};
const cc = (id: number, label: string, o: object = {}) => ({
    id, ids: [id], enabled: true, label, icon: { kind: 'cc', id },
    warnSec: 30, warnHl: true, goneHl: true, renew: 0, arcana: [], mateArcana: [], ...o,
});
const SONG = { renew: 1124 };
const SHARP = { ids: [476, 511], icon: { kind: 'cc', id: 511 } };
const QUIET = { warnHl: false, goneHl: false };

/** What a player of v0.8.2 had who only moved frames: no settings were stored then. */
export const OLD_SETTINGS = {
    v: 2,
    ccBoss: { look, items: [
        cc(1164, '減物保'), cc(1165, '減魔保'), cc(1166, '增傷'), cc(323, '憤衝', { icon: { kind: 'skill', id: 20018 }, arcana: [1] }),
    ] },
    ccSelf: { look: { ...look, title: true }, items: [
        cc(680, '戰場', SONG), cc(192, '活潑', { ...SONG, arcana: [2, 3, 8] }), cc(193, '進行', SONG),
        cc(476, '銳貫', { ...SHARP, warnSec: 15 }), cc(63, '攻水', { arcana: [1, 4, 5, 6, 7, 9, 10] }),
        cc(1121, '魔法攻擊力強', { arcana: [3] }), cc(1150, '鍊金術傷害增', { arcana: [8] }), cc(1225, '倉鼠'),
    ] },
    ccParty: { look: { ...look, names: 'member', arrange: 'byMember' }, items: [
        cc(680, '戰場', { ...SONG, mateArcana: [1, 4, 5, 6, 9, 10] }), cc(192, '活潑', { ...SONG, mateArcana: [2, 3, 8] }), cc(193, '進行'),
        cc(63, '攻水', { mateArcana: [1, 4, 5, 6, 7, 8, 9, 10] }), cc(1121, '攻水', { mateArcana: [3] }), cc(1150, '攻水', { mateArcana: [8] }),
        cc(476, '銳貫', { ...SHARP, mateArcana: [1, 3, 4, 5, 6, 7, 8, 9, 10] }),
        cc(1120, '自然力', { mateArcana: [1] }), cc(1122, '槍眼', { mateArcana: [7], warnSec: 10 }),
        cc(1225, '倉鼠', { mateArcana: [1, 3, 4, 5, 6, 7, 8, 9, 10] }),
    ] },
    burst: { look: { ...look, size: 'c', px: 52, dim: 100 }, items: [cc(516, '覺醒', QUIET), cc(900206, '戰吼', QUIET)] },
    misc: { look: { ...look, size: 'l' }, items: [cc(428, '信念', { icon: { kind: 'cc', id: 21 }, ...QUIET })] },
    cooldown: { look: { ...look, names: true }, items: [[59005, 180, 803], [59143, 60, 0], [59123, 30, 0], [59163, 45, 0]].map(
        ([skillId, cooldownSec, ccId]) => ({ skillId, cooldownSec, ccId, enabled: true, who: 'party', arcana: [] })) },
    voice: { voiceName: '', rate: 1.2, volume: 100, muted: false },
};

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
