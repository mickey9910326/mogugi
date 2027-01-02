// Shared fixtures for the overlay page tests (mocks stay in each test file: vi.mock is hoisted per file).
import { actorManager, bossRaceIds } from '@/store';
import type { eventBase } from '@/protocols';
import { defaultOverlaySettings, type OverlaySettings } from '@/lib/overlaySettings';

export const BOSS_RACE = [...bossRaceIds.value][0];
const base = { Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: '' };

export function appear(Id: string, RaceId: number, At = 100, Name = `n:${Id}`) {
    actorManager.value.onEvent({ EventId: 1, At, Id, Name, RaceId, ...base } as unknown as eventBase);
}

export function hit(Id: string, TargetId: string, At: number, Damage: number) {
    actorManager.value.onEvent({
        EventId: 3, At, Id, TargetId, SkillId: 10, Damage, IsCritical: false, IsDelayed: false,
    } as unknown as eventBase);
}

export function cc(Id: string, CCId: number, At: number, DisableAt: number) {
    actorManager.value.onEvent({
        EventId: 4, At, Id, CCId, DisableAt, AttackerId: '', Params: {},
    } as unknown as eventBase);
}

/** The local character's party roster (EventParty); member names default to n:<id>. */
export function party(At: number, ...ids: string[]) {
    actorManager.value.onEvent({
        EventId: 46, At, Id: 'me', Members: ids.map(Id => ({ Id, Name: `n:${Id}` })),
    } as unknown as eventBase);
}

/** Settings for tests of what the overlay does, apart from what mogugi ships with: heard, and no reminders but a test's own. */
export function testSettings(): OverlaySettings {
    const s = defaultOverlaySettings();
    s.voice.muted = false;
    s.voice.ai.names = false;
    s.mechanics.faith.outside = true;
    for (const sec of ['ccBoss', 'ccParty'] as const) s[sec].look.title = false;
    s.cooldown.look.title = false;
    s.ccBoss.items = s.ccBoss.items.slice(0, 4);
    for (const it of [...s.ccParty.items, ...s.misc.items]) { delete it.notices; delete it.warnAt; }
    return s;
}
