import { dateView, typedDate } from '@/desktop/tabs/records/recordCells';
import { useDropsTab } from '@/desktop/tabs/drops/useDropsTab';
import { rewardItemName } from '@/lib/itemName';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';

export const drops: TabSetup = active => {
    const t = useDropsTab();
    const o = { active };
    const selects = () => [
        { model: t.dungeon, items: t.dungeonItems.value },
        { model: t.boss, items: t.bossItems.value },
        { model: t.source, items: t.SOURCE_ITEMS },
    ];
    publish('drops.options', () => selects().map(s => ({ items: s.items.map(i => i.title) })), o);
    publish('drops.bar', () => ({
        picked: selects().map(s => s.items.findIndex(i => i.value === s.model.value)),
        since: dateView(t.sinceInput.value, '00:00'), loading: t.loading.value,
        sheet: t.error.value ? 'error' : t.loading.value && !t.battles.value.length ? 'loading' : '',
        error: t.error.value ?? '',
        empty: t.battles.value.length ? '沒有符合篩選條件的掉落。' : '沒有獎勵紀錄。',
        runs: t.stats.value.runs, party: t.stats.value.runsWithParty, chests: t.stats.value.chestsSeen,
    }), o);
    publish('drops.lines', () => t.stats.value.lines.map(l => ({
        id: l.itemClass, name: rewardItemName(l.itemClass, l.enchant), source: l.source === 'party' ? '隊伍寶箱' : '個人寶箱',
        count: `${l.occurrences}`, perRun: l.perRun.toFixed(1), share: l.occurrences / t.maxOcc.value, mine: `${l.mine}`,
    })), o);
    onActions('drops', {
        pick: ([which, i]: number[]) => { const s = selects()[which]; s.model.value = s.items[i]?.value ?? ''; },
        date: (text: string) => { const v = typedDate(text, '00:00'); if (v !== null) t.sinceInput.value = v; },
        line: (i: number) => { const l = t.stats.value.lines[i]; if (l) t.pick(l); },
        reload: () => t.reload(),
    });
};
