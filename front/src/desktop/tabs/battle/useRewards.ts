import { computed } from 'vue';
import { liveRewards, rewardsIn, type FightRewards } from '@/lib/rewardsStore';

export interface RewardsInput {
    /** Every player character seen; party members are looked up here by entity id. */
    players: { id: string; name: string }[];
    /** Players who hit the boss; the roster when no party chest names the members. */
    fighters: string[];
    /** The boss's down time and the next boss's (unix seconds); rewards in between are this fight's. */
    from: number | null;
    to: number | null;
    /** The boss is down in the current run and its party chest has not arrived. */
    waiting: boolean;
}

/** The party chest and the personal chests of the selected fight. */
export function useRewards(props: RewardsInput) {
    const picked = computed((): FightRewards => props.from === null
        ? { party: null, chests: [] }
        : rewardsIn(liveRewards.value, props.from, props.to));
    const party = computed(() => picked.value.party);
    const chests = computed(() => picked.value.chests);
    const visible = computed(() => party.value !== null || chests.value.length > 0 || props.waiting);
    const chestOf = (id: string) => chests.value.find(c => c.Id === id);
    // Members are entity ids; without them, the fighters and chest owners. Never every
    // player seen, or bystanders show as "not opened".
    const roster = computed(() => {
        const members = party.value?.Members ?? [];
        const inParty = props.players.filter(p => members.includes(p.id));
        if (inParty.length > 0) return inParty;
        return props.players.filter(p => props.fighters.includes(p.id) || chestOf(p.id));
    });
    const opened = computed(() => roster.value.filter(p => chestOf(p.id)).length);
    // Collapsed row: every personal chest's items summed by class and enchant.
    const personalSum = computed(() => {
        const sum = new Map<string, { cls: number; enchant?: number; count: number }>();
        for (const c of chests.value) {
            for (const it of c.Items ?? []) {
                const k = `${it.ItemClass}:${it.Enchant ?? 0}`;
                const s = sum.get(k) ?? { cls: it.ItemClass, enchant: it.Enchant, count: 0 };
                s.count += it.Count;
                sum.set(k, s);
            }
        }
        return [...sum.values()];
    });
    const winnerText = (w: string) => w || (party.value?.Done ? '沒人拿' : '分配中');
    return { party, chests, visible, chestOf, roster, opened, personalSum, winnerText };
}
