import { computed, ref, watch } from 'vue';
import { badgeLabel, badgeWidth, displayName, displayText, kindTone, type ChatRow } from '@/lib/chatDisplay';
import { CHAT_GROUPS, CHAT_KINDS, classify, isKindVisible, type ChatGroup, type ChatKind } from '@/lib/chatKinds';
import { allHidden, groupCount, groupKinds, senders, totalCount } from '@/desktop/tabs/chat/kindFilter';
import { badgeTitle, splitMatches, timeText } from '@/desktop/tabs/chat/messageText';
import { mmdd, monthOf, SCOPES, useChat } from '@/desktop/tabs/chat/useChat';
import { HELP, useContribute } from '@/desktop/tabs/chat/useContribute';
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import { useToast } from '@/desktop/ui/useToast';
import { at } from '../menus';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';

const TONES = ['say', 'party', 'wh', 'meg', 'trade', 'sys', 'ann', 'npc', 'bat'];
/** Rows sent above and below the visible ones. */
const OVERSCAN = 4;
// Estimated pixel widths of 12px text, to break the kind chips into lines.
const textW = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 14 : 8), 0);
const badgeChars = (kinds: ChatKind[]) => +badgeWidth(kinds).match(/\d+/)![0];

/** One line of text, as `white-space: nowrap` shows it. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ');

export const chat: TabSetup = active => {
    /** The first row on screen, counted in rows; `seq` moves the window to it. */
    const top = ref(0);
    const seq = ref(0);
    const size = ref(30);
    const width = ref(1000);
    const settingsOpen = ref(false);
    const scrollTo = (i: number) => { top.value = i; seq.value++; };
    const c = useChat({ scrollToIndex: scrollTo, active });
    const contribute = useContribute();
    const menu = useContextMenu();
    const toast = useToast();

    const count = computed(() => (c.crossSearch.value ? (c.searching.value ? 0 : c.hits.value.length) : c.shown.value.length));
    const badge = computed(() => badgeChars([...new Set(c.badgeKinds.value)]));
    // A list that is replaced or emptied starts over, as the web list does when it is mounted again.
    watch([c.crossSearch, c.hits, () => count.value === 0], () => {
        scrollTo(!c.crossSearch.value && c.follow.value && c.followable.value ? count.value : 0);
    });

    const rowAt = (i: number): ChatRow | undefined => {
        if (!c.crossSearch.value) return c.shown.value[i];
        const h = c.hits.value[i];
        return h && { e: h.event, kind: classify(h.event), index: h.index };
    };

    function rowView(i: number) {
        const row = rowAt(i)!;
        const search = c.crossSearch.value;
        const text = oneLine(displayText(row));
        let pre = '';
        const marks: { pre: string; hit: string }[] = [];
        for (const p of splitMatches(text, c.q.value)) {
            if (p.m) marks.push({ pre, hit: p.t });
            pre += p.t;
        }
        return {
            at: i, date: search ? mmdd(c.hits.value[i].date) : '', time: timeText(row.e.AtMs),
            badge: badgeLabel(row.kind), tip: badgeTitle(row), tone: TONES.indexOf(kindTone(row.kind)),
            name: displayName(row), from: !!row.e.From, text, marks, flash: !search && i === c.flashAt.value,
        };
    }

    // Another day takes a moment to read; it is not empty meanwhile.
    const loading = ref(0);
    async function reading(work: Promise<unknown>) {
        loading.value++;
        try { await work; } finally { loading.value--; }
    }

    /** Why the list is empty. */
    function emptyText() {
        if (loading.value) return '讀取中…';
        if (c.q.value.trim() || c.who.value) return '沒有符合的訊息';
        if (Object.keys(c.kindCounts.value).length) return '顯示中的分類沒有訊息';
        return c.replaying.value ? '目前沒有訊息' : '這一天沒有訊息';
    }

    publish('chat.list', () => {
        const total = count.value;
        const n = size.value + 2 * OVERSCAN;
        const first = Math.max(0, Math.min(Math.floor(top.value) - OVERSCAN, total - n));
        // A message keeps its place in the array while it is on screen, and so its selected text.
        const rows: ReturnType<typeof rowView>[] = [];
        const len = Math.min(n, total);
        for (let i = first; i < first + len; i++) rows[i % len] = rowView(i);
        const search = c.crossSearch.value;
        return {
            total, rows, top: top.value, seq: seq.value, search,
            follow: !search && c.follow.value && c.followable.value,
            badge: badge.value,
            head: search ? `在${c.scope.value === 'all' ? '全部日期' : '選定範圍'}裡找到 ${c.hits.value.length} 則，新的在上面；點一則跳到那天的那個位置。${c.hits.value.length >= 500 ? '只列出前 500 則。' : ''}`
                : c.scope.value !== 'day' && !c.replaying.value ? `在上面輸入關鍵字，就會搜尋${c.scope.value === 'all' ? '全部日期' : '選定範圍'}的訊息；下面是目前選的那一天。` : '',
            empty: search && c.searching.value ? '搜尋中…' : !search && c.error.value ? c.error.value : total ? '' : emptyText(),
            jump: !search && c.followable.value && !c.follow.value && total > 0
                ? `▼ 回到最新${c.pending.value ? `（${c.pending.value} 則新訊息）` : ''}` : '',
        };
    }, { active });

    publish('chat.side', () => ({
        replaying: c.replaying.value,
        days: c.replaying.value ? [] : c.dayList.value.map((d, i, all) => ({
            date: d.date, month: i === 0 || monthOf(all[i - 1].date) !== monthOf(d.date) ? monthOf(d.date) : '',
            label: `${mmdd(d.date)}${d.date === c.today.value ? '（今天）' : ''}`, on: d.date === c.curDate.value,
        })),
    }), { active });

    publish('chat.bar', () => {
        const items = c.dayItems.value;
        return {
            q: c.q.value, who: c.who.value, scope: SCOPES.findIndex(s => s.value === c.scope.value),
            scopes: SCOPES.map(s => s.label), replaying: c.replaying.value,
            days: items.map(d => d.title),
            from: items.findIndex(d => d.value === c.rangeFrom.value),
            to: items.findIndex(d => d.value === c.rangeTo.value),
            // The result of a search follows nothing.
            // Short, so the toolbar keeps its width while the list is paused.
            live: c.crossSearch.value ? '' : c.liveText.value.replace('⏸ ', '').replace('（往上捲中）', ''), off: !c.followable.value || !c.follow.value,
            paused: c.followable.value && !c.follow.value && !c.replaying.value,
        };
    }, { active });

    function kindLines(g: ChatGroup) {
        const lines: object[][] = [[]];
        const room = width.value - 24;
        let used = 0;
        for (const k of groupKinds(g)) {
            const n = k.unsupported ? '未支援' : `${c.kindCounts.value[k.id] ?? 0}`;
            const w = textW(k.label) + textW(n) + (k.unsupported ? 30 : 51) + 4;
            if (used && used + w > room) { lines.push([]); used = 0; }
            used += w;
            lines[lines.length - 1].push({
                id: k.id, label: k.label, count: n, na: !!k.unsupported,
                on: c.sub.value === k.id, off: !isKindVisible(k.id, c.visibility.value),
            });
        }
        if (used + 60 > room) lines.push([]);
        return lines.map(chips => ({ chips }));
    }

    publish('chat.filter', () => {
        const v = c.visibility.value, counts = c.kindCounts.value, g = c.group.value;
        return {
            groups: [
                { id: 'all', label: '全部', count: `${totalCount(v, counts)}`, on: g === 'all', off: false },
                ...CHAT_GROUPS.map(x => ({
                    id: x.id, label: x.label, count: `${groupCount(x.id, v, counts)}`, on: g === x.id, off: allHidden(x.id, v),
                })),
            ],
            lines: g === 'all' ? [] : kindLines(g),
        };
    }, { active });

    publish('chat.table', () => (settingsOpen.value ? {
        open: true,
        badge: badgeChars(CHAT_KINDS.filter(k => !k.unsupported)),
        rows: CHAT_GROUPS.flatMap(g => [
            { group: g.label },
            ...groupKinds(g.id).map(k => ({
                id: k.id, label: k.label, na: !!k.unsupported, off: !isKindVisible(k.id, c.visibility.value),
                badge: k.unsupported ? '' : badgeLabel(k), tone: TONES.indexOf(kindTone(k)),
                opcode: [k.opcode ?? (k.unsupported ? '' : '其他'), ...(k.alt ?? []).map(a => a.opcode)].join('\n'),
                type: [k.type ?? '', ...(k.alt ?? []).map(a => a.type)].join('\n'),
                senders: senders(k.senders),
                count: k.unsupported ? '未支援' : `${c.kindCounts.value[k.id] ?? 0}`,
            })),
        ]),
    } : null), { active });

    publish('chat.contribute', () => ({
        on: !!contribute.enabled.value, enabled: contribute.enabled.value !== null && !contribute.busy.value,
        uploading: contribute.state.value === 'on', state: contribute.stateText.value, help: HELP,
    }), { active });

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.show('已複製');
        } catch {
            toast.show('複製失敗');
        }
    }

    onActions('chat', {
        day: (date: string) => reading(c.pickDay(date)),
        q: (s: string) => { c.q.value = s; },
        scope: (i: number) => { c.scope.value = SCOPES[i].value; },
        from: (i: number) => { c.rangeFrom.value = c.dayItems.value[i].value; },
        to: (i: number) => { c.rangeTo.value = c.dayItems.value[i].value; },
        clearWho: () => { c.who.value = ''; },
        name: (i: number) => { const from = rowAt(i)?.e.From; if (from) c.who.value = from; },
        hit: (i: number) => reading(c.jumpTo(c.hits.value[i])),
        menu: (p: { key: string; x: number; y: number }) => {
            const row = rowAt(+p.key);
            if (!row) return;
            const name = displayName(row), text = displayText(row);
            menu.open(at(p), [
                { label: '複製訊息', action: () => copy(text) },
                { label: '複製發話者', disabled: !name, action: () => copy(name) },
                { label: '複製整行', action: () => copy(`${timeText(row.e.AtMs)} ${name ? `${name}：` : ''}${text}`) },
            ]);
        },
        // Reported by the window when the user scrolls.
        scrolled: ([row, atBottom]: [number, number]) => {
            top.value = row;
            if (!c.crossSearch.value) c.setAtBottom(atBottom === 1);
        },
        size: (n: number) => { size.value = n; },
        width: (n: number) => { width.value = n; },
        toBottom: () => c.toBottom(),
        group: (id: string) => { c.group.value = id as ChatGroup | 'all'; c.sub.value = ''; },
        kind: (id: string) => { c.sub.value = c.sub.value === id ? '' : id; },
        eye: (id: string) => c.toggleKind(id),
        reset: () => c.setVisibility({}),
        settings: (v: boolean) => { settingsOpen.value = v; },
        contribute: (v: boolean) => contribute.toggle(v),
        openDrops: () => contribute.openPage(),
    });
};
