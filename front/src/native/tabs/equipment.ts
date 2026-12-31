import { ref, watch } from 'vue';
import { useEquipmentTab } from '@/desktop/tabs/equipment/useEquipmentTab';
import { useExtraInfo } from '@/desktop/tabs/equipment/useExtraInfo';
import { useFoldedList } from '@/desktop/tabs/equipment/useFoldedList';
import { useGearCode } from '@/desktop/tabs/equipment/useGearCode';
import { useReadGuide } from '@/desktop/tabs/equipment/useReadGuide';
import { useSourceBoard } from '@/desktop/tabs/equipment/useSourceBoard';
import { useSourceDetail } from '@/desktop/tabs/equipment/useSourceDetail';
import { useSourceTable } from '@/desktop/tabs/equipment/useSourceTable';
import { useStardust } from '@/desktop/tabs/equipment/useStardust';
import { useStatInfo } from '@/desktop/tabs/equipment/useStatInfo';
import { buildCharacterInfo, skillRankLabel } from '@/lib/characterInfo';
import { splitEffect } from '@/lib/effectText';
import { LONG_CODE, gearPageUrl } from '@/lib/gearCode';
import { isDimmed, type GearRow } from '@/lib/gearModel';
import { fmtStat, statRows } from '@/lib/gearStats';
import type { Tip } from '@/lib/itemTooltip';
import { openExternal } from '@/lib/openExternal';
import { buildGearData } from '@/vendor/gear/data.js';
import { gradeDamage } from '@/vendor/gear/stardust.js';
import { rgb } from '../colors';
import { at } from '../menus';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';

// A code can be tens of thousands of characters, too long to lay out in the box.
const CODE_SHOWN = 160;
const NO_TABLES = { data: buildGearData({}) };

/** One line of the detail or of an item tooltip; `kind` says how the window draws it. */
type Line = { kind: string; left?: string; right?: string; key?: string; tone?: string; on?: boolean; swatch?: number };

/** As ItemTip.vue lays a tooltip out. */
export function tipLines(tip: Tip, title = ''): Line[] {
    const out: Line[] = [{ kind: 'tip-gap' }];
    const add = (kind: string, left: string, tone = '') => { out.push({ kind, left, tone }); };
    const section = (name: string, rows: readonly string[], tone = '') => {
        if (!rows.length) return;
        add('tip-section', name);
        for (const l of rows) add('tip-line', l, tone);
    };
    if (title) add('tip-title', title);
    if (tip.imprint) { add('tip-section', '等級'); add('tip-roll', tip.imprint); }
    section('道具屬性', tip.props);
    section('聖水效果', tip.bless, 'mw');
    if (tip.relic.length || tip.relicDesc) {
        add('tip-section', '遺物效果');
        for (const l of tip.relic) add('tip-line', l, 'mw');
        if (tip.relicDesc) add('tip-desc', tip.relicDesc);
    }
    section('魔法陣效果', tip.magicCircle, 'mw');
    if (tip.enchants.length) {
        add('tip-section', '魔力賦予');
        for (const e of tip.enchants) {
            out.push({ kind: 'tip-line', left: `[${e.slot}] ${e.name}`, right: e.rank ? `（等級 ${e.rank}）` : '' });
            if (e.desc) add('tip-desc', e.desc);
        }
    }
    if (tip.upgrades.length || tip.special) {
        add('tip-section', '改造');
        for (const u of tip.upgrades) add('tip-line', u, 'mw');
        if (tip.special) add('tip-roll', tip.special);
    }
    if (tip.energy) { add('tip-section', '聚能'); add('tip-line', tip.energy, 'mw'); }
    if (tip.metalware.length) {
        add('tip-section', '細緻工匠');
        for (const m of tip.metalware) {
            add('tip-line', `${m.name} (${m.level}/${m.max}等級)`, 'mw');
            if (m.value != null) add('tip-desc', `L ${m.value}`);
        }
    }
    for (const g of tip.colorGroups) {
        add('tip-section', g.label);
        g.colors.forEach((c, i) => out.push({ kind: 'tip-color', left: `部位 ${'ABCDEF'[i]}`, right: `#${c.toUpperCase()}`, swatch: rgb(`#${c}`) }));
    }
    out.push({ kind: 'tip-gap' });
    return out;
}

const statsOf = (lines: { label: string; value: string }[]): Line[] => lines.map(l => ({ kind: 'stat', left: l.label, right: l.value }));

export const equipment: TabSetup = (active) => {
    const m = useEquipmentTab(active);
    const o = { active };
    watch(active, on => { if (on) m.retry(); });
    const tables = () => m.tables.value ?? NO_TABLES;

    // --- top: auto update, read steps, gear code ---
    const guide = useReadGuide({
        get items() { return m.reads.value; },
        get replay() { return m.data.value.reads?.replay ?? false; },
    });
    const { code } = useGearCode({ get input() { return m.gearInput.value; } });
    publish('equipment.top', () => ({ autoFetch: m.autoFetch.value }), o);
    publish('equipment.guide', () => ({
        open: guide.open.value, summary: guide.summary.value, all: m.reads.value.every(guide.isRead),
        replay: m.data.value.reads?.replay ?? false,
        items: guide.open.value ? m.reads.value.map(i => ({ state: i.state, label: i.label, method: i.method, time: i.time || '—', note: i.note })) : [],
    }), o);
    publish('equipment.code', () => ({
        has: !!m.gearInput.value.profile,
        preview: code.value.length > CODE_SHOWN ? `${code.value.slice(0, CODE_SHOWN)}…` : code.value,
        lacking: code.value && m.lacking.value.length ? `${m.lacking.value.join('、')}。這些不會放進代碼，也不會算進素質。` : '',
        long: code.value.length > LONG_CODE,
    }), o);

    const open = (title: string) => !m.folded.value.has(title);
    publish('equipment.folds', () => ({
        info: open('基本資訊'), stats: open('素質資訊'), board: open('素質來源'), detail: open('明細'),
        table: open('素質來源總表'), extra: open('星盤、特性、寵物與娃娃包'),
    }), o);

    publish('equipment.info', () => buildCharacterInfo({
        name: m.data.value.name, panel: m.data.value.panel, profile: m.data.value.profile,
    })?.map(r => ({ label: r.label, value: r.value, state: r.state, missing: r.missing ?? '' })) ?? [], o);

    // --- stats ---
    const stats = useStatInfo({
        get totals() { return m.model.value.totals; },
        get classId() { return m.classId.value; },
        get finalDamage() { return m.model.value.finalDamage; },
        get crit() { return m.model.value.crit; },
        get sharpness() { return m.model.value.sharpnessColumn.value; },
        get loading() { return !m.tables.value; },
        get version() { return m.tables.value?.version ?? null; },
        get warning() { return m.warning.value; },
    }, text => { void m.copy(text); });
    const statLine = (s: { key: string; label: string; value: string; partial?: string }) => {
        // A value not read is one dash, and what it leaves out says nothing.
        const none = /^[—／]+$/.test(s.value);
        return {
            key: s.key, label: s.label, value: none ? '—' : s.value, partial: none ? '' : s.partial ?? '',
            cap: s.key === 'critRate' ? stats.critCap.value : '',
        };
    };
    publish('equipment.stats', () => {
        const version = m.tables.value?.version;
        return {
            warning: m.warning.value, loading: !m.tables.value,
            groups: [
                ...stats.groups.value.map(g => ({ rows: g.map(statLine) })),
                ...(m.model.value.finalDamage.length ? [{ rows: m.model.value.finalDamage.map(s => statLine({ key: s.label, ...s })) }] : []),
            ],
            othersCount: stats.others.value.length, othersOpen: stats.othersOpen.value,
            others: stats.othersOpen.value ? stats.lines(stats.others.value).map(statLine) : [],
            note: `遊戲改版後可能失真${version ? `（遊戲資料 v${version}）` : ''}${stats.capsUnknown.value ? '。素質上限未知' : ''}`,
        };
    }, o);

    // --- source board ---
    const board = useSourceBoard({
        get cells() { return m.cells.value; },
        get groups() { return m.sources.value; },
        get selected() { return m.selected.value; },
        get farm() { return m.data.value.farm; },
        get circles() { return m.circles.value; },
        get runes() { return m.runes.value; },
        get read() { return m.totemsRead.value; },
        get worn() { return m.worn.value; },
        get loading() { return !m.tables.value; },
    });
    const slot = (c: (typeof m.cells.value)[number], compact: boolean) => ({
        pocket: c.pocket, label: c.label, has: !!c.entry, id: c.entry?.item.id ?? 0, name: c.entry?.name ?? '',
        brief: c.entry?.brief ?? '', none: m.worn.value ? '無' : '—', tall: c.tall, compact, empty: c.empty,
        on: m.selected.value === `p:${c.pocket}`,
    });
    publish('equipment.board', () => {
        const on = (key: string) => m.selected.value === key;
        const line = (key: string, label: string, value: string, tone = 'none', extra = '') => ({ key, label, value, tone, extra, on: on(key) });
        const farm = board.farmState.value;
        return {
            set: m.weaponSet.value,
            main: board.main.value.map(c => slot(c, false)),
            rows: board.rows.value.map(r => ({ label: r.label, cells: r.cells.map(c => slot(c, true)) })),
            runes: board.runeSlots.value.map(r => ({ key: r.id, label: r.label, value: r.value, extra: r.extra, on: on(r.id) })),
            lines: [
                line('farm', '農場物品', farm.value, farm.state === 'plain' ? 'text' : farm.state,
                    m.data.value.farm?.recorded ? board.summary(board.group('farm')) : ''),
                line('totem', '圖騰', board.totemText.value),
                ...board.others.value.map(x => line(x.id, x.label, x.value)),
                line('circles', '魔法陣', board.circleText.value ?? ''),
            ],
        };
    }, o);

    // --- detail of the selected source ---
    const det = useSourceDetail({
        get row() { return m.selectedRow.value; },
        get group() { return m.selectedGroup.value; },
        get tip() { return m.selectedTip.value; },
        get totemTips() { return m.totemTips.value; },
        get totemsRead() { return m.totemsRead.value; },
        get farm() { return m.data.value.farm; },
        get skills() { return m.skills.value; },
        get runes() { return m.runes.value; },
        get worn() { return m.worn.value; },
    });
    watch(m.selected, () => { det.openTips.value = new Set(); });
    const list = useFoldedList({
        get id() { return det.folded.value?.id ?? ''; },
        get sum() { return det.folded.value?.sum ?? {}; },
        get critCap() { return det.folded.value?.critCap; },
    });
    const dust = useStardust({
        get stardust() { return m.stardust.value!; },
        get data() { return tables().data; },
    });

    function circleLines(): Line[] {
        const circles = m.circles.value;
        const out: Line[] = [{ kind: 'title', left: '魔法陣' }];
        if (!circles) return [...out, { kind: 'text', left: '沒有資料', tone: 'dim' }];
        if (!m.tables.value) return [...out, { kind: 'text', left: '讀取遊戲資料中', tone: 'dim' }];
        if (!circles.sets.length) out.push({ kind: 'text', left: '無', tone: 'dim' });
        if (circles.unchosen) out.push({ kind: 'text', left: circles.unchosen, tone: 'dim' });
        for (const s of circles.sets) {
            const tone = s.chosen ? '' : 'dim';
            out.push({ kind: 'head', left: `第 ${s.no} 組` });
            for (const c of s.cells) {
                if (c.text === null) {
                    out.push({ kind: 'text', left: `讀不到這個魔法陣${c.id ? `（#${c.id}）` : ''}`, tone: 'warn' });
                    continue;
                }
                const head = splitEffect(c.text) ?? { label: c.text, value: '' };
                out.push({ kind: 'line', left: head.label, right: head.value, tone }, { kind: 'stat', left: '等級', right: `${c.level}` });
            }
        }
        return out;
    }

    function sourceLines(): Line[] {
        const row = m.selectedRow.value, kind = det.kind.value, tip = m.selectedTip.value;
        const out: Line[] = [{ kind: 'title', left: det.title.value }];
        const dim = (left: string) => { out.push({ kind: 'text', left, tone: 'dim' }); };
        if (kind === 'p') {
            if (row?.note) out.push({ kind: 'line', left: row.note.label, right: row.note.value });
            if (tip) out.push(...tipLines(tip));
            else if (row!.name === null) dim(m.worn.value ? '無' : '—');
            if (row?.awakening) {
                out.push({ kind: 'head', left: '覺醒能力' });
                for (const a of row.awakening) out.push({ kind: 'line', left: a.name, right: a.value }, { kind: 'stat', left: '等級', right: `${a.level}` });
            }
            for (const t of row?.inactive ?? []) dim(`條件不符合，沒有生效${t && `：${t}`}`);
            return out;
        }
        if (kind === 'ogham') {
            const rune = det.rune.value;
            if (!m.runes.value) dim('—');
            else if (!rune) dim('無');
            else out.push(...statsOf([
                { label: '等級', value: `${rune.level}` },
                { label: '選項', value: `${rune.options.filter(x => x).length} 個` },
                ...statRows(row!.stats),
            ]));
            return out;
        }
        if (kind === 'farm') out.push({ kind: 'text', left: det.farmLine.value.value });
        const folded = det.folded.value;
        if (folded) {
            const sum = list.sumRows.value;
            out.push({ kind: 'line', left: '合計', right: sum.length ? '' : '—' }, ...statsOf(sum));
            out.push({ kind: 'toggle', left: `各項（${folded.count}）`, on: list.open.value });
        }
        if (!folded || list.open.value) {
            for (const s of det.sections.value) {
                if (s.heading) out.push({ kind: 'head', left: s.heading });
                for (const r of s.rows) {
                    const opened = det.openTips.value.has(r.key);
                    out.push({ kind: r.tip ? 'open' : 'line', left: r.name, right: r.state, key: r.key, on: opened, tone: r.dim ? 'dim' : '' });
                    out.push(...statsOf(r.lines), { kind: 'gap' });
                    if (r.tip && opened) out.push(...tipLines(r.tip));
                }
            }
        }
        if (!det.sections.value.length && kind !== 'farm') dim(kind === 'totem' && m.totemsRead.value ? '無' : '—');
        const skills = m.skills.value;
        if (kind === 'skill' && skills?.length) {
            out.push({ kind: 'head', left: '目前秘法技能' });
            for (const s of skills) out.push({ kind: 'line', left: s.name, right: skillRankLabel(s.rank) });
        }
        return out;
    }

    function stardustLines(): Line[] {
        const d = m.stardust.value;
        if (m.selected.value !== 'p:54' || !d) return [];
        if (!d.grade) return [{ kind: 'gap' }, { kind: 'text', left: '沒有星塵的等級', tone: 'dim' }];
        const out: Line[] = [
            { kind: 'gap' },
            { kind: 'line', left: '星塵等級', right: `${d.grade}` },
            { kind: 'line', left: '支援效果傷害', right: `×${gradeDamage(d.grade)}` },
            { kind: 'line', left: '形象的支援傷害加成', right: d.supportDamage ? `+${d.supportDamage}%` : '沒有' },
        ];
        if (!d.enabled) out.push({ kind: 'line', left: '啟用（爆破、閃焰、籠罩）', right: '未讀到' });
        out.push({ kind: 'head', left: '支援效果' });
        for (const e of dust.effects.value) {
            const tone = e.off ? 'dim' : '';
            out.push({ kind: 'line', left: e.name, right: `Lv.${e.level}${e.state}`, tone });
            for (const p of e.parts) {
                out.push(p.line ? { kind: 'stat', left: p.line.label, right: p.line.value, tone } : { kind: 'text', left: p.text, tone: 'dim' });
            }
            out.push({ kind: 'gap' });
        }
        return out;
    }

    publish('equipment.detail', () => (!open('明細') ? { key: m.selected.value, lines: [] } : {
        key: m.selected.value,
        lines: m.selected.value === 'circles' ? circleLines() : [...sourceLines(), ...stardustLines()],
    }), o);

    // The tooltip of the slot under the pointer.
    const hover = ref(0);
    publish('equipment.tip', () => {
        const e = hover.value ? m.entries.value.get(hover.value) : undefined;
        return e?.tip ? tipLines(e.tip, e.name) : [];
    }, { active, every: 0 });

    // --- source table ---
    const table = useSourceTable({
        get groups() { return m.tableGroups.value; },
        get cap() { return m.model.value.capColumn; },
        get sharpness() { return m.model.value.sharpnessColumn; },
        get totals() { return m.model.value.totals; },
        get unclassified() { return m.model.value.unclassified; },
        get buffs() { return m.model.value.buffs; },
        get classId() { return m.classId.value; },
        get warning() { return m.warning.value; },
    });
    publish('equipment.table', () => {
        if (!open('素質來源總表')) return null;
        const cols = table.columns.value;
        const rows: object[] = [];
        const toggle = (id: string) => (table.openRows.value.has(id) ? 2 : 1);
        type Values = Parameters<typeof table.cell>[1];
        const cells = (of: Values) => cols.map(c => table.cell(c.key, of));
        const item = (gid: string, r: GearRow) => {
            // The label of a farm row is long and repeats what its name and state say.
            const label = r.children || gid !== 'farm' ? r.label : r.name === null ? '農場' : '';
            rows.push({
                key: r.key, level: 1, group: false, toggle: r.children ? toggle(r.key) : 0, slot: label ?? '', name: r.name ?? '',
                extra: [r.extra, r.state].filter(Boolean).join('　'),
                under: [r.sub, ...(r.awakening ?? []).map(a => `${a.name} ${a.value}`), r.noFigure ? '缺數值，沒有計入' : ''].filter(Boolean).join('\n'),
                dim: isDimmed(gid as never, r), cells: cells(r),
            });
            if (r.children && table.openRows.value.has(r.key)) {
                r.children.forEach((c, i) => rows.push({ key: `${r.key}:${i}`, level: 2, slot: c.label, name: c.name ?? '', cells: cells(c) }));
            }
        };
        for (const g of m.tableGroups.value) {
            rows.push({
                key: g.id, level: 0, group: true, toggle: toggle(g.id), name: g.label,
                cells: cells({ stats: g.sum, critCap: g.critCap, sharpness: g.sharpness }),
            });
            if (table.openRows.value.has(g.id)) for (const r of g.rows) item(g.id, r);
        }
        const rest = m.model.value.unclassified;
        rows.push({
            key: '', level: 0, name: '未知差值', dim: true,
            cells: cols.map(c => (c.key === 'critCap' || c.key === 'sharpness' ? '—' : fmtStat(c.key, rest[c.key]))),
        });
        const others = table.arcana.value.others.length;
        return {
            warning: m.warning.value,
            otherButton: !others ? '' : table.allColumns.value ? '只顯示主要欄位' : `顯示全部欄位（還有 ${others} 欄）`,
            expandButton: table.allOpen.value ? '全部收合' : '全部展開',
            // A column is as wide as its name: the numbers are all shorter than that.
            columns: cols.map(c => ({ label: c.label, w: Math.max(65, c.label.length * 14 + 21) })),
            rows, foot: cols.map(c => table.totalCell(c.key)), buffNote: table.buffNote.value,
        };
    }, o);

    // --- star chart, traits, pets and dolls ---
    const extra = useExtraInfo({
        get astrology() { return m.data.value.astrology; },
        get skillRanks() { return m.data.value.profile?.skillRanks ?? null; },
        get pets() { return m.data.value.pets; },
        get dolls() { return m.data.value.dolls; },
        get reads() { return m.data.value.reads; },
        get tables() { return m.extraTables.value; },
    });
    publish('equipment.extra', () => {
        if (!open('星盤、特性、寵物與娃娃包')) return null;
        const parts = extra.parts.value.map(p => ({ ...p, open: p.has && extra.open.value.has(p.id) }));
        const isOpen = (id: string) => parts.some(p => p.id === id && p.open);
        const out: Record<string, unknown> = { parts };
        if (isOpen('astrology')) {
            const deck = extra.deck.value, rest = extra.rest.value;
            const hasCharts = !!extra.charts.value?.some(c => c);
            out.tabs = hasCharts ? extra.chartTabs.value.map(t => t.label) : [];
            out.tab = extra.shown.value;
            out.chart = hasCharts ? extra.chart.value.map(s => ({
                skill: s.skill, name: s.name, effects: s.effects.map(e => ({ icon: e.icon ?? 0, name: e.name, text: e.text })),
            })) : [];
            out.chartNote = !hasCharts ? `星盤：${extra.chartSummary.value}` : extra.chart.value.length ? '' : '這一組是空的';
            out.deckNote = !deck ? extra.unread('cards') : extra.deckEmpty.value ? '沒有放卡片' : '';
            out.deck = deck && !extra.deckEmpty.value ? deck.cards.map(c => ({
                blank: !c, icon: c?.icon ?? 0, name: c?.name ?? '', level: c && c.level !== null ? `Lv.${c.level}` : '',
                type: c?.type ? `・${c.type}` : '', text: c?.text ?? '',
            })) : [];
            out.bonuses = deck && !extra.deckEmpty.value ? deck.bonuses : [];
            out.deckOpen = !!deck && !extra.deckEmpty.value && deck.open;
            out.restTitle = deck ? (extra.deckEmpty.value ? '卡片等級' : '其他卡片') : '';
            out.restNote = deck && !rest ? '遊戲沒有送出這個角色的卡片等級' : '';
            out.rest = deck && rest ? rest.map(g => ({
                type: g.type ?? 0, name: g.name, cards: g.cards.map(c => `${c.name} Lv.${c.level}`).join('　　'),
            })) : [];
        }
        if (isOpen('traits')) {
            out.traits = extra.traits.value!.map(t => ({
                trait: t.icon?.kind === 'trait_card', icon: t.icon?.id ?? 0,
                category: t.icon?.kind === 'trait_card' ? t.icon.category : 0, name: t.name, level: `Lv.${t.rank}`,
            }));
        }
        if (isOpen('pets')) out.pets = extra.pets.value.map(([a, b, c]) => ({ a: `${a}`, b: `${b}`, c: `${c}` }));
        if (isOpen('dolls')) out.dolls = extra.dolls.value!.map(([a, b]) => ({ a, b }));
        return out;
    }, o);

    // --- actions ---
    type At = { key: string; x: number; y: number };
    const tableRow = (key: string) => m.tableGroups.value.flatMap(g => g.rows).find(r => r.key === key);
    onActions('equipment', {
        autoFetch: (on: boolean) => { m.autoFetch.value = on; },
        refresh: () => m.refresh(),
        guide: () => { guide.open.value = !guide.open.value; },
        copyCode: () => (code.value ? m.copy(code.value) : undefined),
        openCode: () => { if (code.value) openExternal(gearPageUrl(code.value)); },
        fold: (title: string) => {
            const next = new Set(m.folded.value);
            if (!next.delete(title)) next.add(title);
            m.folded.value = next;
        },
        set: (n: number) => { m.weaponSet.value = n ? 1 : 0; },
        select: (key: string) => { m.picked.value = key; },
        hover: (pocket: number) => { hover.value = pocket; },
        slotMenu: (e: At) => {
            const cell = m.cells.value.find(c => c.pocket === Number(e.key));
            if (cell) m.slotMenu(at(e), cell);
        },
        statMenu: (e: At) => {
            const s = [
                ...stats.groups.value.flat(), ...stats.lines(stats.others.value),
                ...m.model.value.finalDamage.map(f => ({ key: f.label, ...f })),
            ].find(x => x.key === e.key);
            if (s) stats.menu(at(e), s);
        },
        rowMenu: (e: At) => { const row = tableRow(e.key); if (row) m.rowMenu(at(e), row); },
        toggleList: () => list.toggle(),
        toggleTip: (key: string) => {
            det.toggleTip(key);
            det.openTips.value = new Set(det.openTips.value);
        },
        otherStats: () => { stats.othersOpen.value = !stats.othersOpen.value; },
        otherColumns: () => { table.allColumns.value = !table.allColumns.value; },
        expandAll: () => table.toggleAll(),
        toggleRow: (id: string) => {
            table.toggle(id);
            table.openRows.value = new Set(table.openRows.value);
        },
        part: (id: string) => extra.toggle(id),
        chartTab: (n: number) => { extra.shown.value = n; },
    });
};
