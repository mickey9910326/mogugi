// State and actions of the 訊息 tab, shared by the Vue tab and the native UI.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { eventGameMessage } from '@/protocols';
import { getChatDay, getChatDays, searchChat, type ChatHit } from '@/lib/chatApi';
import { rowVisible, type ChatRow } from '@/lib/chatDisplay';
import { classify, isKindVisible, kindById, type ChatGroup, type KindVisibility } from '@/lib/chatKinds';
import { chatEpoch, liveGameMessages, localDate, pruneGameMessagesBefore } from '@/lib/chatStore';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { useLicenseGuard, useSession } from '../../session';
import { dayMerger, rowBuilder } from './liveList';

const SEARCH_DELAY_MS = 250;
export type Scope = 'day' | 'range' | 'all';
export const SCOPES: Array<{ value: Scope; label: string }> = [
    { value: 'day', label: '當天' }, { value: 'range', label: '範圍' }, { value: 'all', label: '全部' },
];

export const monthOf = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}`;
export const mmdd = (d: string) => `${d.slice(4, 6)}/${d.slice(6, 8)}`;

export function useChat(list: {
    scrollToIndex(i: number): void;
    /** While false the day list is not rebuilt. */
    active?: () => boolean;
}) {
    const session = useSession();
    const guard = useLicenseGuard();
    const replaying = computed(() => session.source.value?.Mode === 'replay');
    const todayOf = () => localDate(Date.now() / 1000);
    const today = ref(todayOf());

    // --- display settings (only overrides are stored) ---
    const isRecord = (v: unknown): v is KindVisibility =>
        typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'boolean');
    const visibility = ref<KindVisibility>(loadSetting('chatKindVisibility', {}, isRecord));
    function setVisibility(next: KindVisibility) {
        visibility.value = next;
        saveSetting('chatKindVisibility', next);
    }
    function toggleKind(id: string) {
        const next = { ...visibility.value };
        const want = !isKindVisible(id, next);
        if (want === kindById(id)?.defaultVisible) delete next[id];
        else next[id] = want;
        setVisibility(next);
    }

    // --- data ---
    const days = ref<Array<{ date: string; bytes: number }>>([]);
    const curDate = ref(today.value);
    const fileEvents = ref<eventGameMessage[]>([]);
    const error = ref('');
    const dayList = computed(() => (days.value.some(d => d.date === today.value) ? days.value : [{ date: today.value, bytes: 0 }, ...days.value]));
    const followable = computed(() => replaying.value || curDate.value === today.value);

    const merge = dayMerger();
    const build = rowBuilder();
    function currentEvents(): eventGameMessage[] {
        if (replaying.value) return liveGameMessages.value.slice().sort((a, b) => a.AtMs - b.AtMs);
        if (curDate.value === today.value) return merge(fileEvents.value, liveGameMessages.value, today.value);
        return fileEvents.value;
    }
    let held: eventGameMessage[] = [];
    const events = computed(() => (list.active?.() === false ? held : (held = currentEvents())));
    const allRows = computed(() => build(events.value));
    const kindCounts = computed(() => {
        const c: Record<string, number> = {};
        for (const r of allRows.value) c[r.kind.id] = (c[r.kind.id] ?? 0) + 1;
        return c;
    });

    let daySeq = 0;
    async function loadDay(date: string) {
        const my = ++daySeq;
        fileEvents.value = [];
        error.value = '';
        try {
            const got = await getChatDay(date);
            if (my === daySeq) fileEvents.value = got;
        } catch (e) {
            if (guard(e) || my !== daySeq) return;
            console.error('chat day failed', e);
            if (date !== today.value) error.value = '無法載入這一天的訊息，請稍後再試。';
        }
    }
    async function loadDays() {
        try {
            days.value = await getChatDays();
            const sorted = dayList.value.map(d => d.date);
            rangeTo.value = sorted[0];
            rangeFrom.value = sorted[Math.min(6, sorted.length - 1)];
        } catch (e) {
            if (!guard(e)) console.error('chat days failed', e);
        }
    }

    // --- filters ---
    const group = ref<ChatGroup | 'all'>('all');
    const sub = ref('');
    const q = ref('');
    const who = ref('');
    const scope = ref<Scope>('day');
    const rangeFrom = ref(today.value);
    const rangeTo = ref(today.value);
    const dayItems = computed(() => dayList.value.map(d => ({ value: d.date, title: `${d.date.slice(0, 4)}/${mmdd(d.date)}` })));

    function kindPass(row: ChatRow): boolean {
        if (sub.value) return row.kind.id === sub.value;
        if (!rowVisible(row, visibility.value)) return false;
        return group.value === 'all' || row.kind.group === group.value;
    }
    function textPass(e: eventGameMessage): boolean {
        if (who.value && e.From !== who.value) return false;
        const needle = q.value.trim().toLowerCase();
        return !needle || `${e.From}${e.Message}`.toLowerCase().includes(needle);
    }
    const shown = computed(() => allRows.value.filter(r => kindPass(r) && textPass(r.e)));

    // --- cross-day search ---
    const crossSearch = computed(() => !replaying.value && scope.value !== 'day' && (q.value.trim() !== '' || who.value !== ''));
    const hits = ref<ChatHit[]>([]);
    /** The kinds whose badges are on screen; they share the widest label's width. */
    const badgeKinds = computed(() => (crossSearch.value ? hits.value.map(h => classify(h.event)) : shown.value.map(r => r.kind)));
    const searching = ref(false);
    let searchTimer = 0;
    let searchSeq = 0;
    async function runSearch() {
        const my = ++searchSeq;
        searching.value = true;
        const [from, to] = [rangeFrom.value, rangeTo.value].sort();
        try {
            const res = await searchChat(
                { q: q.value.trim(), name: who.value, ...(scope.value === 'range' ? { from, to } : {}) },
                e => kindPass({ e, kind: classify(e), index: 0 }),
                undefined,
                () => my === searchSeq,
            );
            if (my === searchSeq) hits.value = res;
        } catch (e) {
            if (!guard(e)) console.error('chat search failed', e);
            if (my === searchSeq) hits.value = [];
        } finally {
            if (my === searchSeq) searching.value = false;
        }
    }
    function scheduleSearch() {
        clearTimeout(searchTimer);
        searchSeq++;
        if (!crossSearch.value) { hits.value = []; searching.value = false; return; }
        searching.value = true;
        searchTimer = window.setTimeout(() => void runSearch(), SEARCH_DELAY_MS);
    }
    watch([q, who, scope, rangeFrom, rangeTo, sub, group, visibility], scheduleSearch);
    onBeforeUnmount(() => { clearTimeout(searchTimer); clearTimeout(flashTimer); });

    // --- list: follow, jump, flash ---
    const follow = ref(true);
    const pending = ref(0);
    const flashAt = ref(-1);
    let flashTimer = 0;

    function toBottom() {
        follow.value = true;
        pending.value = 0;
        void nextTick(() => list.scrollToIndex(shown.value.length));
    }
    function setAtBottom(atBottom: boolean) {
        if (atBottom) { follow.value = true; pending.value = 0; } else follow.value = false;
    }
    watch(() => shown.value.length, (n, o) => {
        if (!followable.value) return;
        if (follow.value) toBottom();
        else if (n > o) pending.value += n - o;
    });

    const eventKey = (e: eventGameMessage) => `${e.AtMs}|${e.Id}|${e.Message}`;
    async function jumpTo(hit: ChatHit) {
        // Stop following first: clearing the filters grows the list and would scroll to the bottom.
        follow.value = false;
        q.value = ''; who.value = ''; scope.value = 'day';
        if (hit.date !== curDate.value) {
            curDate.value = hit.date;
            await loadDay(hit.date);
        }
        await nextTick();
        pending.value = 0;
        const key = eventKey(hit.event);
        let at = shown.value.findIndex(r => eventKey(r.e) === key);
        if (at < 0) at = shown.value.findIndex(r => r.index === hit.index);
        if (at < 0) return;
        follow.value = false;
        list.scrollToIndex(Math.max(0, at - 5));
        flashAt.value = at;
        clearTimeout(flashTimer);
        flashTimer = window.setTimeout(() => { flashAt.value = -1; }, 2000);
    }

    async function pickDay(date: string) {
        if (date === curDate.value && !replaying.value) return;
        curDate.value = date;
        toBottom();
        await loadDay(date);
    }

    // Midnight rollover: a timer and the newest live message both advance `today`.
    async function setToday(next: string) {
        if (next <= today.value) return;
        const wasOnToday = curDate.value === today.value;
        today.value = next;
        if (!replaying.value) pruneGameMessagesBefore(next);
        if (wasOnToday) { curDate.value = next; fileEvents.value = []; }
        await Promise.all([loadDays(), wasOnToday ? loadDay(next) : Promise.resolve()]);
    }
    const dayTimer = window.setInterval(() => { if (!replaying.value) void setToday(todayOf()); }, 30_000);
    onBeforeUnmount(() => clearInterval(dayTimer));
    watch(() => liveGameMessages.value.length, n => {
        const last = liveGameMessages.value[n - 1];
        if (last && !replaying.value) void setToday(localDate(last.At));
    });

    // The store was cleared (source change or reconnect): messages flushed since the
    // last load now live only in today's file.
    watch(chatEpoch, () => {
        if (!replaying.value && curDate.value === today.value) void loadDay(today.value);
    });

    watch(replaying, async r => {
        scope.value = 'day';
        if (r) { toBottom(); return; }
        today.value = todayOf();
        curDate.value = today.value;
        toBottom();
        await Promise.all([loadDays(), loadDay(today.value)]);
    }, { immediate: true });

    const liveText = computed(() => {
        if (replaying.value) return '重播中';
        if (curDate.value !== today.value) return '過去的紀錄';
        return follow.value ? '● 即時' : '⏸ 已暫停（往上捲中）';
    });

    return {
        replaying, today, visibility, setVisibility, toggleKind, curDate, error, dayList, followable, kindCounts,
        group, sub, q, who, scope, rangeFrom, rangeTo, dayItems, shown, crossSearch, hits, badgeKinds, searching,
        follow, pending, flashAt, liveText, toBottom, setAtBottom, jumpTo, pickDay,
    };
}
