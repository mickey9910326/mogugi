// Counts and texts of the kind chips and the kind table.
import { CHAT_KINDS, isKindVisible, type ChatGroup, type KindVisibility } from '@/lib/chatKinds';

type Counts = Record<string, number>;

export const groupKinds = (g: ChatGroup) => CHAT_KINDS.filter(k => k.group === g);
const visibleSum = (kinds: typeof CHAT_KINDS, v: KindVisibility, counts: Counts) =>
    kinds.filter(k => isKindVisible(k.id, v)).reduce((n, k) => n + (counts[k.id] ?? 0), 0);
export const groupCount = (g: ChatGroup, v: KindVisibility, counts: Counts) => visibleSum(groupKinds(g), v, counts);
export const totalCount = (v: KindVisibility, counts: Counts) => visibleSum(CHAT_KINDS, v, counts);
export const allHidden = (g: ChatGroup, v: KindVisibility) =>
    !groupKinds(g).some(k => !k.unsupported && isKindVisible(k.id, v));

const SENDER: Record<string, string> = { server: '伺服器', self: '自身', player: '玩家', npc: 'NPC、怪物' };
export const senders = (s?: string[]) => (s ?? []).map(x => SENDER[x]).join('、');
