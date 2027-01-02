// The overlay settings tab; the same choices and rules as the Vue files in desktop/tabs/overlay.
import { computed, ref, shallowRef } from 'vue';
import { useOverlayState } from '@/desktop/overlay/useOverlayState';
import { overlaySettings, updateOverlaySettings } from '@/desktop/overlay/overlayLink';
import { ARCANA, toggleArcana } from '@/desktop/tabs/overlay/arcanaChoices';
import { HOTKEY_INVALID, hotkeyKey, slintKey } from '@/desktop/tabs/overlay/hotkeyKeys';
import { fieldSummary } from '@/desktop/tabs/overlay/frameSummary';
import { ARRANGE, CD_NAMES, followOptions, GAP, namesOptions } from '@/desktop/tabs/overlay/lookChoices';
import { PICKER_TAG, searchPicks, type PickerItem, type PickerMark } from '@/desktop/tabs/overlay/pickerItems';
import {
    addedCond, COND_MODES, defaultSentence, editedCond, JOINS, kindPatch, KINDS, placeholders, removedCond, TARGETS,
} from '@/desktop/tabs/overlay/ruleEdit';
import { patchReminder, reminderRows, ROOM_NAME, type Reminder, type Way } from '@/desktop/tabs/overlay/reminders';
import { DEFAULT_CC_ID, parseTimes, ruleSummary } from '@/desktop/tabs/overlay/ruleSummary';
import type { FrameBlockView, MoveTo } from '@/desktop/tabs/overlay/sectionLayout';
import { pickSize, sizeOptions, sizePx, typedSize, type SizeValue } from '@/desktop/tabs/overlay/sizeChoices';
import { setAlerts, setOwnVoice, setVoice, useAlertsSettings } from '@/desktop/tabs/overlay/useAlertsSettings';
import { setAiVoice, SPEAKERS, useAiVoice, VOICE_MODELS } from '@/desktop/tabs/overlay/useAiVoice';
import { useCcSettings } from '@/desktop/tabs/overlay/useCcSettings';
import { FILTERS, useCooldownSettings, WHO } from '@/desktop/tabs/overlay/useCooldownSettings';
import { COLUMNS, MAX_ROWS, MIN_ROWS, TOP, useDpsSettings } from '@/desktop/tabs/overlay/useDpsSettings';
import { COLORS, resetBg, resetColors, set as setGeneral, setScale, setTenths, TENTHS_INFO } from '@/desktop/tabs/overlay/useGeneralSettings';
import {
    FAITH, FIELDS, isField, isSpoken, resetFieldLook, SAFE_ROOM, setFaith, setFieldLook, setLead, setOrbColor, setSafeRoom, setSound, soundName, useFrameSwitch,
} from '@/desktop/tabs/overlay/useMechanicsSettings';
import { MEMBER_COLS, useMemberFilter } from '@/desktop/tabs/overlay/useMemberFilter';
import { useShareExport } from '@/desktop/tabs/overlay/useShareExport';
import { useShareImport } from '@/desktop/tabs/overlay/useShareImport';
import { useContextMenu } from '@/desktop/ui/useContextMenu';
import type { MemberKey } from '@/lib/memberFilter';
import { ownerCharacterName, condNameMap, skillNameMap } from '@/store';
import { ruleSentence } from '@/lib/alertRules';
import { heardParts, noticeKey, NOTICE_SECTIONS, noticeSentence, noticeTemplate, readyKey, sampleValues } from '@/lib/ccNotices';
import { readySentence, readyTemplate } from '@/lib/cooldownReady';
import { availableCCs } from '@/lib/ccTracking';
import { COMPONENT_NAMES, layoutOf } from '@/lib/overlayComponents';
import {
    BALL_ITEM, FAITH_ITEM, emptyNotice, NOTICE_KINDS, noticeKindsOf, DPS_FONT_PX, DEFAULT_PAD, ICON_SIZE_PX, itemKey, SAFE_ROOM_ITEM, TEXT_PX, dimOf, toneKeysOf, toneName, toneOf, TONES,
    type CcItem, type CcLook, type CcNotice, type CcSectionId, type NoticeKind, type CooldownLook, type PanelBg, type SectionId, type OrbColor, type SizePresets, type ToneKey,
} from '@/lib/overlaySections';
import { MAX_TEXT, SHARE_ERROR_TEXT, shareFileName } from '@/lib/overlayShareCodec';
import { REGIONS, regionSummary, type RegionId } from '@/lib/overlayShareMerge';
import { ALERT_FONT_PX, alertPx, DEFAULT_BG, defaultAiVoice, type AlertRule } from '@/lib/overlaySettings';
import { insertAt, partsText, utf8Size, type Part, type Token } from '@/lib/sentence';
import { ccName } from '@/lib/util';
import { itemName } from '@/overlay/sectionView';
import { SAMPLE_BOSS, SAMPLE_NAMES } from '@/overlay/sampleData';
import { clipKey, voiceLines } from '@/overlay/voiceClips';
import { at } from '../menus';
import { fontChanged } from '../overlayDraw';
import { onHost } from '../prelude';
import { onActions, publish } from '../view';
import { mount } from '../vue';
import type { TabSetup } from './index';
import { alertsPreview, dpsPreview, fieldPreview, framePreview, pagePreview } from './lookPreview';

type Page = 'general' | 'dps' | SectionId | 'alertText' | 'alertVoice' | 'rules';
const PAGES: { id: Page; label: string }[] = [
    { id: 'general', label: '通用' }, { id: 'dps', label: '簡易戰鬥資訊' }, { id: 'ccBoss', label: 'BOSS CC' },
    { id: 'ccSelf', label: '自身 CC' }, { id: 'ccParty', label: '隊伍 CC' }, { id: 'cooldown', label: '技能冷卻' },
    { id: 'misc', label: '雜項' }, { id: 'burst', label: '爆發提示' }, { id: 'alertText', label: '文字提醒' },
    { id: 'alertVoice', label: '語音提醒' }, { id: 'rules', label: '進階提醒' },
];
const PICKER_VIEWS = ['圖示', '清單'];
/** Which settings a 雜項 mechanic has: 0 not a mechanic, 1 安全屋, 2 三四王紅球 (icon and arcana only), 3 信念. */
const mechanicOf = (section: string, id: number) => (section !== 'misc' ? 0 : id === SAFE_ROOM_ITEM ? 1 : id === BALL_ITEM ? 2 : id === FAITH_ITEM ? 3 : 0);
const ORB_COLOR_NAMES: Record<OrbColor, string> = { text: '文字顏色', clock: '鐘點顏色', bar: '血條顏色' };
const BURST_NAMES: Record<number, string> = { 516: '覺醒', 900206: '戰吼', 803: '崩壞的波動', 900207: '戰吼演奏倒數' };
/** The sliders count whole steps: 0.05 each. */
const RATE_STEPS = 20;
const TOKEN_NAMES: Record<Token, string> = { 名字: '玩家名稱', CC: 'CC 名稱', 技能: '技能名稱', 秒: '剩餘秒數', 次數: '剩餘次數' };
const SWATCHES = [DEFAULT_BG, '#1c2740', '#2a1d3d', '#3d1c1c', '#1c3a2b', '#ffffff'];
const labels = (list: readonly { label: string }[]) => list.map(o => o.label);
const indexOf = (list: readonly { value: unknown }[], v: unknown) => list.findIndex(o => o.value === v);

export const overlay: TabSetup = active => {
    const { state, setLocked, setHotkey, restartElevated, setHidden, setVisibleHotkey } = useOverlayState();
    const o = { active, every: 0 };
    const { frameOn, setFrame } = useFrameSwitch();
    const menu = useContextMenu();

    // --- the open page; its logic lives only while it is shown, like the Vue page under v-if ---
    const page = ref<Page>('general');
    const detail = ref(false);
    const makePage = (id: Page) => mount(() => ({
        id,
        members: id === 'general' ? useMemberFilter() : null,
        dps: id === 'dps' ? useDpsSettings() : null,
        cc: id === 'ccBoss' || id === 'ccSelf' || id === 'ccParty' || id === 'burst' || id === 'misc'
            ? useCcSettings(() => id as CcSectionId) : null,
        cd: id === 'cooldown' ? useCooldownSettings() : null,
        alerts: id === 'alertText' || id === 'alertVoice' || id === 'rules' ? useAlertsSettings() : null,
        ai: id === 'alertVoice' ? useAiVoice(() => spokenLines.value) : null,
        // Only to try the voices of an item.
        voice: id === 'cooldown' || NOTICE_SECTIONS.some(x => x === id) ? useAlertsSettings() : null,
    }));
    /** 自身 CC is part of 隊伍 CC, and its own page does nothing. */
    const merged = () => !!overlaySettings.value.ccParty.withSelf;
    /** The reminder or item a link led to, scrolled into view. */
    const jump = ref('');
    const openRow = ref('');
    /** Rows turned off on this visit stay listed, to be turned on again. */
    const keptRows = ref<ReadonlySet<string>>(new Set());
    const skillNameOf = (id: number) => skillNameMap.value[id] ?? `技能 ${id}`;
    /** What can be spoken, without the names only known in a party. */
    const spokenLines = computed(() => voiceLines(overlaySettings.value, {
        own: ownerCharacterName.value, mates: [], ccNameOf: id => ccName(condNameMap.value, id), itemNameOf: it => itemName('ccSelf', String(it.id), it), skillNameOf,
    }));
    let mounted = makePage('general');
    const ctx = shallowRef(mounted.value);
    function openPage(id: Page) {
        if (id === page.value) return;
        mounted.scope.stop();
        mounted = makePage(id);
        page.value = id;
        query.value = '';
        ccPick.value = '';
        jump.value = '';
        openRow.value = '';
        keptRows.value = new Set();
        ctx.value = mounted.value;
    }
    publish('overlay.page', () => ({
        pages: labels(PAGES), page: PAGES.findIndex(p => p.id === page.value), faded: merged() ? PAGES.findIndex(p => p.id === 'ccSelf') : 0, detail: detail.value,
    }), o);

    // --- lock bar ---
    const listen = ref(0);
    const invalid = ref('');
    const stopListening = () => { listen.value = 0; invalid.value = ''; };
    publish('overlay.bar', () => {
        const s = state.value;
        return {
            locked: s?.locked ?? true, hotkey: s?.hotkey ?? '', hotkeyError: s?.hotkeyError ?? '',
            notElevated: s?.elevated === false, elevateError: s?.elevateError ?? '',
            hidden: s?.hidden ?? false, visibleHotkey: s?.visibleHotkey ?? '', visibleHotkeyError: s?.visibleHotkeyError ?? '',
            unlicensed: !!s && !s.licensed, noGame: !!s && !s.gameFound,
            listen: listen.value, invalid: invalid.value,
        };
    }, o);

    // --- 通用 ---
    const rgb = (hex: string) => parseInt(hex.slice(1), 16);
    publish('overlay.general', () => {
        const c = ctx.value.members;
        if (!c) return null;
        const g = overlaySettings.value.general;
        const member = (name: string, label: string, isSelf: boolean, cells: Record<MemberKey, unknown>) => ({
            name, label, cells: MEMBER_COLS.map(col => ({ on: cells[col.key] === true, disabled: c.disabled(name, col.key, isSelf) })),
        });
        return {
            scale: overlaySettings.value.scale, tenths: g.tenths ?? false, tenthsInfo: TENTHS_INFO,
            bg: { own: true, color: rgb(g.bg.color), hex: g.bg.color, alpha: g.bg.alpha, pad: g.bg.pad ?? DEFAULT_PAD },
            colors: COLORS.map(x => ({ key: x.key, label: x.label, color: rgb(g[x.key]), hex: g[x.key] })),
            columns: labels(MEMBER_COLS),
            party: c.rows.value.map(r => member(r.name, r.isSelf ? `${r.name}（自身）` : r.name, r.isSelf, c.stored(r.name))),
            filtered: overlaySettings.value.members.map(m => member(m.name, m.name, m.name === ownerCharacterName.value, m)),
        };
    }, o);

    // --- shared look fields ---
    const sizeView = (v: SizeValue, presets: SizePresets) => {
        const options = sizeOptions(presets);
        return { options: labels(options), index: indexOf(options, v.size), px: `${sizePx(v, presets)}`, custom: v.size === 'c' };
    };
    const bgView = (bg: PanelBg | null) => {
        const fallback = overlaySettings.value.general.bg;
        const v = bg ?? fallback;
        return { own: !!bg, color: rgb(v.color), hex: v.color, alpha: v.alpha, pad: v.pad ?? fallback.pad ?? DEFAULT_PAD };
    };
    /** A panel background after one of its controls changed. */
    function bgPatch(bg: PanelBg | null, field: string, value: string): PanelBg | null {
        if (field === 'bgMode') return value === '1' ? { ...overlaySettings.value.general.bg } : null;
        if (!bg) return null;
        if (field === 'bgColor') return { ...bg, color: value };
        if (field === 'bgAlpha') return { ...bg, alpha: Number(value) };
        return { ...bg, pad: Number(value) };
    }

    // --- 簡易戰鬥資訊 ---
    publish('overlay.dps', () => {
        const c = ctx.value.dps;
        if (!c) return null;
        const d = c.d.value;
        return {
            font: sizeView({ size: d.font, px: d.fpx }, DPS_FONT_PX),
            rows: c.rows.value, fewest: c.rows.value <= MIN_ROWS, most: c.rows.value >= MAX_ROWS,
            bg: bgView(d.bg), preview: dpsPreview(overlaySettings.value, c.rows.value, layoutOf('dps', state.value?.layout).width),
            columns: COLUMNS.map(x => ({ key: x.key, label: x.label, on: d.columns[x.key] })),
            top: TOP.map(x => ({ key: x.key, label: x.label, on: d.top[x.key] })),
        };
    }, o);

    // A file that was refused, shown under the sound row that asked for it.
    const soundError = ref({ target: '', text: '' });
    const soundView = (target: string, path: string) =>
        ({ soundName: soundName(path), soundError: soundError.value.target === target ? soundError.value.text : '' });

    // --- CC and cooldown pages ---
    const lookView = (f: FrameBlockView, section: SectionId, mainTitle: string, placeholder = COMPONENT_NAMES[section]) => {
        const l = f.look;
        const cooldown = section === 'cooldown';
        const names = cooldown ? CD_NAMES : namesOptions(section as CcSectionId);
        return {
            follow: f.follow === null ? -1 : f.follow ? 0 : 1, followOptions: labels(followOptions(section, mainTitle)),
            titleOn: l.title, titleText: l.titleText, placeholder,
            size: sizeView({ size: l.size, px: l.px }, ICON_SIZE_PX), text: sizeView({ size: l.text, px: l.tpx }, TEXT_PX),
            namesLabel: cooldown ? '顯示名字' : section === 'burst' ? '' : '圖示下方', names: labels(names),
            namesIndex: indexOf(names, cooldown ? ((l as CooldownLook).names ? 'on' : 'off') : (l as CcLook).names),
            arranged: section === 'ccParty' || cooldown, arrange: indexOf(ARRANGE, l.arrange), gap: indexOf(GAP, l.gap),
            dim: cooldown || section === 'burst' ? -1 : (l as CcLook).dim, dimLabel: '平常不透明度', bg: bgView(l.bg),
            // The other pages show theirs once, at the top.
            preview: section === 'misc' ? framePreview(overlaySettings.value, section, previewFrame(f, placeholder), selfName()) : undefined,
        };
    };
    const selfName = () => ownerCharacterName.value || '你的名稱';
    const previewFrame = (f: FrameBlockView, placeholder: string) => ({ look: f.look, keys: f.keys, title: f.look.titleText || placeholder, name: f.title });
    const chips = (chosen: number[]) => [{ id: 0, label: '不限', on: chosen.length === 0 },
        ...ARCANA.map(a => ({ id: a.id, label: a.name, on: chosen.includes(a.id) }))];
    /** 文字＋語音 of one reminder; '' when it does neither. */
    const waysOf = (n?: { text: boolean; voice: boolean }) => [n?.text && '文字', n?.voice && '語音'].filter(Boolean).join('＋');
    const noticeView = (key: string, target: string, n: CcNotice, textHint: string, voiceHint: string, parts: (way: Way) => Part[]) => {
        return {
            key, text: n.text, voice: n.voice, textMessage: n.textMessage, voiceMessage: n.voiceMessage, textHint, voiceHint,
            textParts: n.text ? parts('text') : [], voiceParts: n.voice && !n.sound ? parts('voice') : [],
            target, ...soundView(target, n.sound),
        };
    };
    /** What a reminder of a CC item says, with made-up values. */
    const noticeParts = (way: Way, n: CcNotice, kind: NoticeKind, it: CcItem, section: string) => (way === 'voice' ? heardParts(n, kind, section === 'ccParty', valuesOf(it, kind, section))
        : noticeSentence(way, n, kind, section === 'ccParty', valuesOf(it, kind, section)));
    const valuesOf = (it: CcItem, kind: NoticeKind, section: string) => ({
        name: section === 'ccBoss' ? SAMPLE_BOSS : SAMPLE_NAMES[0], cc: ctx.value.cc?.nameOf(it) ?? '', label: it.label, ...sampleValues(it, kind),
    });
    const noticeViews = (it: CcItem, section: CcSectionId) => noticeKindsOf(section, it.id).map(k => {
        const party = section === 'ccParty', ball = it.id === BALL_ITEM && (it.count ? 'count' : 'once');
        const n = { ...emptyNotice(), ...it.notices?.[k] };
        return noticeView(k, noticeKey(section, it.id, k), n, noticeTemplate('text', k, party, ball), noticeTemplate('voice', k, party, ball), way => noticeParts(way, n, k, it, section));
    });
    const ccView = (it: CcItem) => ({ key: itemKey(it), iconKind: it.icon.kind, icon: it.icon.id });

    const openField = ref('');
    const fieldViews = () => FIELDS.map(k => {
        const l = overlaySettings.value.mechanics[k];
        return {
            key: k, label: COMPONENT_NAMES[k], on: frameOn(k), open: openField.value === k, summary: fieldSummary(l),
            font: sizeView({ size: l.font, px: l.fpx }, DPS_FONT_PX), bg: bgView(l.bg),
            colors: k !== 'orbs' ? [] : (Object.keys(ORB_COLOR_NAMES) as OrbColor[]).map(c => {
                const own = overlaySettings.value.mechanics.orbs[c];
                return { key: c, label: ORB_COLOR_NAMES[c], color: rgb(own), hex: own };
            }),
            preview: openField.value === k ? fieldPreview(overlaySettings.value, k, layoutOf('orbs', state.value?.layout).width) : undefined,
        };
    });

    onHost('font', fontChanged);
    publish('overlay.section', () => {
        const { cc, cd, id } = ctx.value;
        const c = cc ?? cd;
        if (!c) return null;
        const section = id as SectionId;
        const blocks = c.blocks.value;
        const solo = section === 'misc';
        const nameOf = (f: FrameBlockView) => (solo ? cc!.itemsOf(f.keys).map(cc!.nameOf)[0] : undefined);
        const { safeRoom: room, faith } = overlaySettings.value.mechanics;
        const items = (f: FrameBlockView) => {
            if (cc) {
                return section === 'burst' ? [] : cc.itemsOf(f.keys).map(it => {
                    const open = cc.openId.value === it.id;
                    const view = { ...ccView(it), block: f.id, name: cc.nameOf(it), enabled: it.enabled, open, jump: jump.value === itemKey(it), mechanic: mechanicOf(section, it.id), ways: [...new Set(NOTICE_KINDS.flatMap(k => waysOf(it.notices?.[k]).split('＋')))].filter(Boolean).sort().join('、') };
                    if (!open) return view;
                    return {
                        ...view, label: it.label,
                        watch: it.ids.map(w => ({ id: w, label: cc.cc(w), on: it.ids.length > 1 && w !== it.id })),
                        music: cc.isMusic(it), renew: it.renew, renewText: it.renew ? `身上有${cc.cc(it.renew)}` : '',
                        notices: noticeViews(it, section as CcSectionId),
                        warnAt: it.warnAt?.join(', ') ?? '', warnAtHint: `${it.warnSec}`,
                        warnSec: `${it.warnSec}`, warnHl: it.warnHl, goneHl: it.goneHl, count: !!it.count,
                        arcana: chips(it.arcana), mate: section === 'ccParty' ? chips(it.mateArcana) : [],
                    };
                });
            }
            return cd!.itemsOf(f.keys).map(it => {
                const open = cd!.openId.value === it.skillId;
                const view = {
                    key: itemKey(it), block: f.id, iconKind: 'skill', icon: it.skillId,
                    name: cd!.nameOf(it.skillId), enabled: it.enabled, open, jump: jump.value === itemKey(it), ways: waysOf(it.ready).split('＋').filter(Boolean).join('、'),
                };
                if (!open) return view;
                const mate = it.who !== 'self';
                const n = { ...emptyNotice(), ...it.ready };
                return {
                    ...view, secs: `${it.cooldownSec}`, who: indexOf(WHO, it.who), arcana: chips(it.arcana),
                    notices: [noticeView('ready', readyKey(it.skillId), n, readyTemplate(mate), readyTemplate(mate), way => readySentence(way, n, mate, SAMPLE_NAMES[0], cd!.nameOf(it.skillId)))],
                };
            });
        };
        return {
            title: COMPONENT_NAMES[section], merge: section !== 'ccSelf' && section !== 'ccParty' ? 0 : merged() ? 2 : 1, faded: section === 'ccSelf' && merged(), grouped: section === 'ccParty', cooldown: !cc, lookOnly: section === 'burst', who: labels(WHO),
            frameOn: section === 'burst' && frameOn('burst'), solo,
            fields: solo ? fieldViews() : [],
            preview: solo ? undefined : pagePreview(overlaySettings.value, section, blocks.map(f => previewFrame(f, COMPONENT_NAMES[section])), selfName()),
            safeRoom: solo ? { voice: room.voice, sayName: room.sayName, lead: `${room.lead}`, ...soundView(SAFE_ROOM, room.sound) } : undefined,
            faith: solo ? { voice: faith.voice, outside: faith.outside, lead: `${faith.lead}`, ...soundView(FAITH, faith.sound) } : undefined,
            burst: section !== 'burst' ? [] : cc!.sec.value.items.map(it => ({
                ...ccView(it), name: BURST_NAMES[it.id], enabled: it.enabled, open: cc!.openId.value === it.id, noneShown: !it.noneOff,
                tones: toneKeysOf(it.id).map(k => ({ key: k, label: toneName(it.id, k), color: rgb(toneOf(it, k)), hex: toneOf(it, k), alpha: dimOf(it, k, cc!.sec.value.look) })),
            })),
            blocks: blocks.map(f => ({
                id: f.id, title: f.title, summary: f.summary, open: f.open, main: f.kind === 'section',
                look: f.open ? lookView(f, section, blocks[0].title, nameOf(f)) : undefined, items: items(f),
            })),
        };
    }, o);

    function lookPatch(blockId: string, field: string, value: string) {
        const { dps, cc, cd, id } = ctx.value;
        if (isField(blockId)) {
            const l = overlaySettings.value.mechanics[blockId];
            const v = { size: l.font, px: l.fpx };
            if (field !== 'size' && field !== 'px') { setFieldLook(blockId, x => { x.bg = bgPatch(x.bg, field, value); }); return; }
            const next = field === 'size' ? pickSize(v, sizeOptions(DPS_FONT_PX)[Number(value)].value, DPS_FONT_PX) : typedSize(value, 10, 40);
            if (next) setFieldLook(blockId, x => { x.font = next.size; x.fpx = next.px; });
            return;
        }
        if (dps) {
            const d = dps.d.value;
            if (field === 'size' || field === 'px') {
                const v = { size: d.font, px: d.fpx };
                const next = field === 'size' ? pickSize(v, sizeOptions(DPS_FONT_PX)[Number(value)].value, DPS_FONT_PX) : typedSize(value, 10, 40);
                if (next) dps.setFont(next);
            } else dps.set(x => { x.bg = bgPatch(x.bg, field, value); });
            return;
        }
        const c = cc ?? cd;
        const block = c?.blocks.value.find(b => b.id === blockId);
        if (!c || !block) return;
        const l = block.look;
        const section = id as SectionId;
        const patch = (p: Record<string, unknown>) => c.onLook(block.id, { ...l, ...p } as typeof l);
        const sized = (v: SizeValue, presets: SizePresets, min: number, max: number) =>
            (field.endsWith('px') ? typedSize(value, min, max) : pickSize(v, sizeOptions(presets)[Number(value)].value, presets));
        switch (field) {
            case 'follow': c.onFollow(block.id, value === '0'); break;
            case 'title': patch({ title: value === '1' }); break;
            case 'titleText': patch({ titleText: value }); break;
            case 'names': patch({ names: cd ? value === '0' : namesOptions(section as CcSectionId)[Number(value)].value }); break;
            case 'arrange': patch({ arrange: ARRANGE[Number(value)].value }); break;
            case 'gap': patch({ gap: GAP[Number(value)].value }); break;
            case 'dim': patch({ dim: Number(value) }); break;
            case 'size': case 'px': {
                const v = sized({ size: l.size, px: l.px }, ICON_SIZE_PX, 16, 96);
                if (v) patch({ size: v.size, px: v.px });
                break;
            }
            case 'tsize': case 'tpx': {
                const v = sized({ size: l.text, px: l.tpx }, TEXT_PX, 9, 24);
                if (v) patch({ text: v.size, tpx: v.px });
                break;
            }
            default: patch({ bg: bgPatch(l.bg, field, value) });
        }
    }

    /** One control of a CC item's reminder; `try` plays it as it would be heard. */
    function noticePatch(it: CcItem, kind: NoticeKind, field: string, value: string) {
        const { cc, voice, id } = ctx.value;
        if (!cc) return;
        const n = { ...emptyNotice(), ...it.notices?.[kind] };
        if (field === 'try') {
            voice?.speak(partsText(noticeParts('voice', n, kind, it, id)), n.sound, { key: noticeKey(id, it.id, kind) });
            return;
        }
        const next = field === 'text' || field === 'voice' ? { ...n, [field]: value === '1' } : { ...n, [field]: value };
        cc.setItem(it.id, x => { x.notices = { ...x.notices, [kind]: next }; });
        // The text has nowhere to go while the frame of 提醒 is off.
        if (field === 'text' && next.text && !frameOn('alerts')) setFrame('alerts', true);
    }
    /** The same of a cooldown that ends. */
    function readyPatch(skillId: number, field: string, value: string) {
        const { cd, voice } = ctx.value;
        const it = cd?.sec.value.items.find(i => i.skillId === skillId);
        if (!cd || !it) return;
        const n = { ...emptyNotice(), ...it.ready };
        if (field === 'try') {
            voice?.speak(partsText(readySentence('voice', n, it.who !== 'self', SAMPLE_NAMES[0], cd.nameOf(skillId))), n.sound, { key: readyKey(skillId) });
            return;
        }
        const on = value === '1';
        cd.setItem(skillId, x => { x.ready = { ...n, [field]: field === 'text' || field === 'voice' ? on : value }; });
        if (field === 'text' && on && !frameOn('alerts')) setFrame('alerts', true);
    }

    function itemPatch(key: string, field: string, value: string) {
        const { cc, cd } = ctx.value;
        const n = Number(key);
        const on = value === '1';
        if (cd) {
            const it = cd.sec.value.items.find(i => i.skillId === n);
            if (!it) return;
            if (field.startsWith('notice.')) readyPatch(n, field.split('.')[2], value);
            else if (field === 'open') cd.openId.value = cd.openId.value === n ? null : n;
            else if (field === 'reset') cd.reset(n);
            else if (field === 'remove') cd.remove(it);
            else if (field === 'secs') cd.setSecs(n, value);
            else if (field === 'enabled') cd.setItem(n, x => { x.enabled = on; });
            else if (field === 'who') cd.setItem(n, x => { x.who = WHO[Number(value)].value; });
            else if (field === 'arcana') cd.setItem(n, x => { x.arcana = value === '0' ? [] : toggleArcana(x.arcana, Number(value)); });
            return;
        }
        const it = cc?.sec.value.items.find(i => i.id === n);
        if (!cc || !it) return;
        if (field.startsWith('notice.')) { noticePatch(it, field.split('.')[1] as NoticeKind, field.split('.')[2], value); return; }
        switch (field) {
            case 'open': cc.openId.value = cc.openId.value === n ? null : n; break;
            case 'reset': cc.reset(n); break;
            case 'remove': cc.remove(it); break;
            case 'label': cc.setLabel(n, value); break;
            case 'warnSec': cc.setWarnSec(n, value); break;
            case 'enabled':
                cc.setItem(n, x => { x.enabled = on; });
                // The frame holds just this item, so one switch shows it.
                if (on && ctx.value.id === 'misc' && !frameOn(`misc-${key}`)) setFrame(`misc-${key}`, true);
                break;
            case 'warnAt': cc.setItem(n, x => { const t = parseTimes(value); if (t.length) x.warnAt = t; else delete x.warnAt; }); break;
            case 'warnHl': cc.setItem(n, x => { x.warnHl = on; }); break;
            case 'count': cc.setItem(n, x => { if (on) x.count = true; else delete x.count; }); break;
            case 'noneShown': cc.setItem(n, x => { if (on) delete x.noneOff; else x.noneOff = true; }); break;
            case 'tone.cast': case 'tone.none': case 'tone.on': cc.setItem(n, x => {
                const k = field.slice(5) as ToneKey;
                const { [k]: _, ...rest } = x.tones ?? {};
                const tones = value === TONES[k] ? rest : { ...rest, [k]: value };
                if (Object.keys(tones).length) x.tones = tones; else delete x.tones;
            }); break;
            case 'dim.cast': case 'dim.none': case 'dim.on': cc.setItem(n, x => { x.dims = { ...x.dims, [field.slice(4)]: Number(value) }; }); break;
            case 'goneHl': cc.setItem(n, x => { x.goneHl = on; }); break;
            case 'arcana': cc.setItem(n, x => { x.arcana = value === '0' ? [] : toggleArcana(x.arcana, Number(value)); }); break;
            case 'mate': cc.setItem(n, x => { x.mateArcana = value === '0' ? [] : toggleArcana(x.mateArcana, Number(value)); }); break;
            case 'watchDel': cc.setItem(n, x => { x.ids = x.ids.filter(w => w !== Number(value)); }); break;
            case 'renewDel': cc.setItem(n, x => { x.renew = 0; }); break;
            case 'icon': case 'alt': case 'renew': query.value = ''; cc.openPicker({ mode: field, id: n }); break;
        }
    }

    function moveMenu(p: { key: string; x: number; y: number }) {
        const [blockId, key] = p.key.split('/');
        const c = ctx.value.cc ?? ctx.value.cd;
        const f = c?.blocks.value.find(b => b.id === blockId);
        if (!c || !f) return;
        const i = f.keys.indexOf(key);
        const fixed = f.kind === 'unit';
        const item = (label: string, to: MoveTo, disabled: boolean) => ({ label, disabled, action: () => c.move(key, to) });
        menu.open(at(p), [
            item('往前', { step: -1 }, fixed || i <= 0),
            item('往後', { step: 1 }, fixed || i >= f.keys.length - 1),
            'divider',
            ...c.blocks.value.map(b => item(b.id === f.id ? `${b.title}（目前）` : b.title, { frame: b.id }, b.id === f.id)),
            'divider',
            item('＋ 新的框', 'new', fixed),
        ]);
    }

    // --- the picker over the page ---
    const query = ref('');
    const pickView = ref(0);
    interface Picking {
        title: string; items: PickerItem[]; iconKind: string; markOf: (id: number) => PickerMark;
        sources?: { value: string; label: string }[]; source?: string;
    }
    const picking = computed((): Picking | null => {
        const { cc, cd } = ctx.value;
        if (cc) {
            const p = cc.picker.value;
            return p ? { ...p, source: cc.iconSrc.value } : null;
        }
        if (!cd?.picking.value) return null;
        return { title: '新增技能', items: cd.skills.value, iconKind: 'skill', markOf: cd.markOf, sources: FILTERS, source: cd.filter.value };
    });
    const shownPicks = computed(() => (picking.value ? searchPicks(picking.value.items, query.value) : []));
    publish('overlay.picker', () => {
        const p = picking.value;
        if (!p) return null;
        return {
            open: true, title: p.title, kind: p.iconKind, views: PICKER_VIEWS, view: pickView.value,
            sources: labels(p.sources ?? []), source: indexOf(p.sources ?? [], p.source),
            items: shownPicks.value.map(x => {
                const mark = p.markOf(x.id);
                return { id: x.id, name: x.name, sub: x.sub ?? `${x.id}`, tag: PICKER_TAG[mark], added: mark === 'added', cur: mark === 'cur' };
            }),
        };
    }, o);
    function closePicker() {
        const { cc, cd } = ctx.value;
        if (cc) cc.pickCtx.value = null;
        if (cd) cd.picking.value = false;
    }

    // --- 提醒 ---
    /** The CC list open in a rule editor: "ruleId/slot", slot -1 being the watched CC. */
    const ccPick = ref('');
    const ccQuery = ref('');
    const found = computed(() => (ccPick.value ? availableCCs({
        tracked: [], targetCCIds: [], defaults: [], catalogue: Object.keys(condNameMap.value).map(Number),
        search: ccQuery.value, nameOf: id => ccName(condNameMap.value, id),
    }) : null));
    const soundAsk = ref({ n: 0, target: '' });
    publish('overlay.soundAsk', () => soundAsk.value, o);
    const wayOf = (id: Page): Way | null => (id === 'alertText' ? 'text' : id === 'alertVoice' ? 'voice' : null);
    const rows = computed((): Reminder[] => {
        const way = wayOf(ctx.value.id);
        return way ? reminderRows(overlaySettings.value, way, {
            ccNameOf: id => ccName(condNameMap.value, id), player: SAMPLE_NAMES[0], bossName: SAMPLE_BOSS,
            itemNameOf: (sec, it) => itemName(sec, itemKey(it), it) || ccName(condNameMap.value, it.id), skillNameOf,
        }, keptRows.value) : [];
    });
    /** What a row of 語音提醒 plays now: 0 nothing to tell, 1 the file made, 2 none made yet, 3 something else. */
    function voiceState(r: Reminder): { state: string; tone: number } {
        const { voice } = overlaySettings.value;
        const ai = ctx.value.ai;
        if (!r.on || !r.live || voice.muted) return { state: '', tone: 0 };
        if (r.sound) return { state: '自選音檔', tone: 3 };
        if (!voice.ai.on || !ai) return { state: 'Windows 語音', tone: 3 };
        const lines = spokenLines.value.filter(x => x.key === r.key);
        // Only the name of a boss or a teammate leaves a reminder without a sentence.
        if (!lines.length) return { state: voice.ai.names && /^(cc\/ccParty|cd)\//.test(r.key) ? '組隊時生成' : 'Windows 語音', tone: 3 };
        const there = lines.map(x => ai.made.value.get(clipKey(x.text, x.rate)));
        if (there.every(x => x?.windows)) return { state: 'Windows 語音', tone: 3 };
        return there.every(x => x?.file || x?.windows) ? { state: '已生成', tone: 1 } : { state: '未生成', tone: 2 };
    }
    /** The speed and volume of one row; its file is made anew at another speed. */
    const ownView = (r: Reminder) => {
        const { voice } = overlaySettings.value;
        const own = voice.own?.[r.key] ?? {};
        const rate = own.rate ?? voice.rate;
        const ai = ctx.value.ai;
        return {
            ownRate: own.rate !== undefined, rate: Math.round(rate * RATE_STEPS), rateText: `${rate.toFixed(2)}x`,
            ownVolume: own.volume !== undefined, volume: Math.round(own.volume ?? voice.volume),
            canMake: voiceState(r).tone === 2 && !!ai?.modelReady.value && !ai.working.value,
        };
    };
    const rowView = (r: Reminder, way: Way) => {
        const ink = r.look.color ?? overlaySettings.value.alerts.color;
        return {
            key: r.key, iconKind: r.icon.kind, icon: r.icon.id, name: r.name, when: r.live ? r.when : `${r.when}（${r.page === 'ccSelf' && merged() ? '已併入隊伍 CC' : '已關閉'}）`, on: r.on, live: r.live,
            parts: r.parts, message: r.message || r.hint, hint: r.hint, fixed: r.fixed,
            tokens: r.tokens.map(t => ({ token: `{${t}}`, label: t === '名字' && r.boss ? '目標名稱' : TOKEN_NAMES[t], size: utf8Size(`{${t}}`) })), open: openRow.value === r.key, jump: jump.value === r.key, named: r.key === ROOM_NAME,
            px: r.look.px ? `${r.look.px}` : '', keep: r.look.keep ? `${r.look.keep}` : '', loud: !!r.look.loud,
            ownColor: !!r.look.color, color: rgb(ink), hex: ink,
            ...soundView(r.key, r.sound), ...(way === 'voice' ? { ...voiceState(r), ...ownView(r) } : {}),
        };
    };
    const textPreview = () => {
        const on = rows.value.filter(r => r.on && r.live).slice(0, 4).map(r => ({ text: r.sample, loud: r.look.loud, look: r.look }));
        const first = rows.value.find(r => r.key === openRow.value);
        // The row being edited is always among them.
        const own = first && !on.some(x => x.look === first.look) ? [{ text: first.sample, loud: first.look.loud, look: first.look }] : [];
        const items = [...own, ...on].slice(0, 4);
        return alertsPreview(overlaySettings.value, items.length ? items : [{ text: '戰場的序曲 剩 30 秒' }], layoutOf('alerts', state.value?.layout).width);
    };
    /** One control of a row of 文字提醒 or 語音提醒. */
    function remindPatch(key: string, field: string, value: string) {
        const way = wayOf(ctx.value.id);
        const r = rows.value.find(x => x.key === key);
        if (!way || !r) return;
        const patch = (c: Parameters<typeof patchReminder>[3]) => updateOverlaySettings(s => patchReminder(s, key, way, c));
        const whole = (min: number, max: number) => (value.trim() ? typedSize(value, min, max)?.px : undefined);
        switch (field) {
            case 'open': openRow.value = openRow.value === key ? '' : key; break;
            case 'back':
                openPage(r.page);
                detail.value = true;
                jump.value = r.item;
                if (ctx.value.cc) ctx.value.cc.openId.value = Number(r.item);
                else if (ctx.value.cd) ctx.value.cd.openId.value = Number(r.item);
                else if (ctx.value.alerts) ctx.value.alerts.editing.value = r.item;
                break;
            case 'try': ctx.value.alerts?.speak(r.key === ROOM_NAME ? ownerCharacterName.value || r.sample : r.sample, r.sound, { key }); break;
            case 'ownRate': setOwnVoice(key, { rate: value === '1' ? overlaySettings.value.voice.rate : undefined }); break;
            case 'rate': setOwnVoice(key, { rate: Number(value) / RATE_STEPS }); break;
            case 'ownVolume': setOwnVoice(key, { volume: value === '1' ? overlaySettings.value.voice.volume : undefined }); break;
            case 'volume': setOwnVoice(key, { volume: Number(value) }); break;
            case 'make': void ctx.value.ai?.generateOne(key); break;
            case 'on':
                keptRows.value = new Set([...keptRows.value, key]);
                patch({ on: value === '1' });
                // The text has nowhere to go while its frame is off.
                if (way === 'text' && value === '1' && !frameOn('alerts')) setFrame('alerts', true);
                break;
            case 'message': patch({ message: value === r.hint ? '' : value }); break;
            case 'insert': {
                const [from, to, token, ...text] = value.split(':');
                patch({ message: insertAt(text.join(':'), Number(from), Number(to), token) });
                break;
            }
            case 'loud': patch({ look: { loud: value === '1' ? true : undefined } }); break;
            case 'color': patch({ look: { color: value || undefined } }); break;
            case 'ownColor': patch({ look: { color: value === '1' ? overlaySettings.value.alerts.color : undefined } }); break;
            case 'px': patch({ look: { px: whole(10, 60) } }); break;
            case 'keep': patch({ look: { keep: whole(1, 600) } }); break;
        }
    }
    const ruleParts = (way: Way, r: AlertRule) => ruleSentence(way, r, {
        sec: r.times[0] ?? 0, name: r.target === 'boss' ? SAMPLE_BOSS : SAMPLE_NAMES[0], cc: ccName(condNameMap.value, r.ccId),
    });
    publish('overlay.alerts', () => {
        const c = ctx.value.alerts;
        if (!c) return null;
        const a = ctx.value.ai;
        const way = wayOf(ctx.value.id);
        const s = overlaySettings.value;
        const editor = (r: AlertRule) => {
            const cc = (id: number, slot: number) => ({
                id, name: c.nameOf(id), open: ccPick.value === `${r.id}/${slot}`,
            });
            return {
                kind: indexOf(KINDS, r.kind), target: indexOf(TARGETS, r.target), watches: r.kind !== 'periodic',
                countdown: r.kind === 'countdown', cc: cc(r.ccId, -1), times: r.times.join(', '), every: `${r.every}`,
                conds: r.conds.map((x, i) => ({ mode: indexOf(COND_MODES, x.mode), cc: cc(x.ccId, i) })),
                join: indexOf(JOINS, r.join), text: r.text, voice: r.voice, loud: r.loud,
                textMessage: r.textMessage, voiceMessage: r.voiceMessage, sentence: defaultSentence(r),
                textParts: r.text ? ruleParts('text', r) : [], voiceParts: r.voice && !r.sound ? ruleParts('voice', r) : [],
                textHint: `可用 ${placeholders(r)}；留空用預設句`, voiceHint: `可用 ${placeholders(r)}${r.target === 'boss' ? '；留空時名字念「目標」' : ''}`,
                keep: `${r.textKeep}`, condFails: r.dismiss.condFails, ccEnds: r.dismiss.ccEnds, replaced: r.dismiss.replaced,
                dungeonOnly: r.dungeonOnly, ...soundView(r.id, r.sound),
            };
        };
        const f = found.value;
        return {
            frameOn: frameOn('alerts'), rows: way ? rows.value.map(r => rowView(r, way)) : [],
            preview: way === 'text' ? textPreview() : undefined,
            panelSummary: `不透明度 ${s.alerts.opacity}%・文字 ${alertPx(s.alerts)} px・停留 ${s.alerts.keep} 秒`,
            source: s.voice.muted ? 0 : s.voice.ai.on ? 2 : 1,
            voiceSummary: s.voice.muted ? '不念任何提醒' : s.voice.ai.on ? `AI 語音・${a?.told.value.text ?? ''}` : 'Windows 語音',
            voiceTone: !s.voice.muted && s.voice.ai.on ? a?.told.value.tone ?? 0 : 0,
            opacity: s.alerts.opacity, bg: rgb(s.alerts.bg), hex: s.alerts.bg, swatches: SWATCHES.map(h => ({ color: rgb(h), hex: h })),
            size: sizeView({ size: s.alerts.fontSize, px: s.alerts.fpx }, ALERT_FONT_PX), ink: rgb(s.alerts.color), inkHex: s.alerts.color,
            keep: `${s.alerts.keep}`,
            // The first entry is the default voice: the list shows it as the empty choice.
            voices: c.voiceItems.value.slice(1).map(v => v.title),
            voice: c.voiceItems.value.findIndex(v => v.value === s.voice.voiceName) - 1,
            rate: Math.round(s.voice.rate * RATE_STEPS), rateText: `${s.voice.rate.toFixed(2)}x`, volume: s.voice.volume,
            // The windows take no null for a part of a view.
            ai: a ? {
                space: a.space.value, models: a.models.value, speakers: SPEAKERS.map(x => x.title),
                speaker: s.voice.ai.model === 'kokoro' ? SPEAKERS.findIndex(x => x.sid === s.voice.ai.sid) : -1,
                pitch: s.voice.ai.pitch, names: s.voice.ai.names, percent: a.percent.value, step: a.step.value,
                told: a.told.value.text, tone: a.told.value.tone, button: a.told.value.button, complete: a.complete.value, canGenerate: a.canGenerate.value, error: a.error.value, making: c.making.value, tryHint: c.tryHint.value, unread: c.unread.value,
            } : undefined,
            kinds: labels(KINDS), targets: labels(TARGETS), modes: labels(COND_MODES), joins: labels(JOINS),
            rules: c.rules.value.map(r => ({
                id: r.id, enabled: r.enabled, jump: jump.value === r.id, summary: ruleSummary(r, c.nameOf), open: c.editing.value === r.id,
                editor: c.editing.value === r.id ? editor(r) : undefined,
            })),
            found: f ? f.list.map(id => ({ id, label: `${c.nameOf(id)} ${id}` })) : [],
            foundNote: !f ? '' : f.overflow > 0 ? `還有 ${f.overflow} 筆，請用搜尋縮小範圍` : f.list.length === 0 ? '沒有符合的狀態' : '',
        };
    }, o);

    function rulePatch(id: string, field: string, value: string) {
        const c = ctx.value.alerts;
        const r = c?.rules.value.find(x => x.id === id);
        if (!c || !r) return;
        const on = value === '1';
        const patch = (p: Partial<AlertRule>) => c.patchRule({ ...r, ...p });
        const i = Number(value.split(':')[0]);
        switch (field) {
            case 'enabled': patch({ enabled: on }); break;
            case 'edit': c.editing.value = c.editing.value === id ? null : id; ccPick.value = ''; break;
            case 'remove': c.removeRule(id); break;
            case 'preview': c.speak(partsText(ruleParts('voice', r)), r.sound, { key: r.id }); break;
            case 'kind': patch(kindPatch(r, KINDS[i].value)); break;
            case 'target': patch({ target: TARGETS[i].value }); break;
            case 'cc': ccPick.value = ccPick.value === `${id}/${i}` ? '' : `${id}/${i}`; ccQuery.value = ''; break;
            case 'times': { const t = parseTimes(value); if (t.length > 0) patch({ times: t }); break; }
            case 'every': { const n = Math.round(Number(value)); if (n >= 1) patch({ every: Math.min(3600, n) }); break; }
            case 'keep': { const n = Math.round(Number(value)); if (n >= 1) patch({ textKeep: Math.min(600, n) }); break; }
            case 'condAdd': patch({ conds: addedCond(r) }); break;
            case 'condDel': patch({ conds: removedCond(r, i) }); ccPick.value = ''; break;
            case 'condMode': patch({ conds: editedCond(r, i, { mode: COND_MODES[Number(value.split(':')[1])].value }) }); break;
            case 'join': patch({ join: JOINS[i].value }); break;
            case 'text': patch({ text: on }); break;
            case 'voice': patch({ voice: on }); break;
            case 'dungeonOnly': patch({ dungeonOnly: on }); break;
            case 'loud': patch({ loud: on }); break;
            case 'textMessage': patch({ textMessage: value }); break;
            case 'voiceMessage': patch({ voiceMessage: value }); break;
            case 'condFails': case 'ccEnds': case 'replaced': patch({ dismiss: { ...r.dismiss, [field]: on } }); break;
        }
    }
    function ccChosen(ccId: number) {
        const [id, slot] = ccPick.value.split('/');
        const c = ctx.value.alerts;
        const r = c?.rules.value.find(x => x.id === id);
        ccPick.value = '';
        if (!c || !r) return;
        const i = Number(slot);
        c.patchRule(i < 0 ? { ...r, ccId: ccId || DEFAULT_CC_ID } : { ...r, conds: editedCond(r, i, { ccId }) });
    }

    // --- 匯出／匯入 ---
    // The window shows the file dialogs: it gets the request here and sends a loaded text back.
    const file = ref({ n: 0, save: false, name: '', text: '', max: MAX_TEXT });
    publish('overlay.file', () => file.value, o);
    const exportOpen = ref(false);
    const out = useShareExport();
    publish('overlay.export', () => (exportOpen.value ? {
        open: true, text: out.text.value, meta: `${out.count.value} 字`,
        warn: out.tooLong.value ? `${out.count.value} 字，超過 Discord 單則訊息上限；直接貼上會變成 message.txt 附件，對方用「從檔案匯入」即可` : '',
        copied: out.copied.value,
    } : null), o);

    const importOpen = ref(false);
    const imp = useShareImport();
    publish('overlay.import', () => {
        if (!importOpen.value) return null;
        const p = imp.payload.value;
        const a = imp.applied.value;
        const step = a ? 2 : p ? 1 : 0;
        const reset = imp.resetting.value;
        return {
            open: true, step, error: imp.error.value ? SHARE_ERROR_TEXT[imp.error.value] : '', undone: imp.undone.value,
            reset, done: !a ? '' : imp.undone.value ? `已復原成${reset ? '重設' : '匯入'}前的設定`
                : `已${reset ? '重設' : '套用'} ${a.regions} 個大區${a.withPos ? `，其中 ${a.withPos} 個連同位置` : ''}`,
            any: imp.importCount.value > 0,
            rows: step !== 1 ? [] : REGIONS.map(r => ({
                id: r.id, label: r.label, sub: !reset ? regionSummary(p!, r.id) : r.id === 'alerts' ? '進階提醒會全部清掉' : '', take: imp.picks[r.id].import,
                place: imp.picks[r.id].position, hasPosition: r.hasPosition,
            })),
        };
    }, o);
    let debounce: ReturnType<typeof setTimeout> | undefined;
    function resetImport() {
        clearTimeout(debounce);
        imp.reset();
    }

    const flag = (s: string) => s === '1';
    const split = (s: string): [string, string] => {
        const i = s.indexOf('=');
        return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
    };
    const hex = (s: string) => (/^#?[0-9a-f]{6}$/i.test(s.trim()) ? `#${s.trim().replace('#', '').toLowerCase()}` : null);

    onActions('ovset', {
        page: (i: number) => { stopListening(); detail.value = true; openPage(PAGES[i].id); },
        back: () => { detail.value = false; },

        lock: (on: boolean) => { stopListening(); setLocked(on); },
        hide: (on: boolean) => { stopListening(); setHidden(on); },
        restart: () => restartElevated(),
        listen: (i: number) => { listen.value = i; invalid.value = ''; },
        key: ([text, mods]: [string, string]) => {
            if (!listen.value) return;
            const [ctrl, alt, shift, meta] = [...mods].map(flag);
            const r = hotkeyKey(slintKey(text, ctrl, alt, shift, meta));
            if (r.do === 'wait') return;
            if (r.do === 'invalid') { invalid.value = HOTKEY_INVALID; return; }
            const which = listen.value;
            stopListening();
            if (r.do === 'set') (which === 1 ? setHotkey : setVisibleHotkey)(r.hotkey);
        },
        listenStop: (i: number) => { if (listen.value === i) stopListening(); },

        check: ([target, v]: [string, string]) => {
            const [name, key] = split(target);
            const on = flag(v);
            if (name === 'tenths') setTenths(on);
            else if (name === 'column') ctx.value.dps?.set(x => { x.columns[key as keyof typeof x.columns] = on; });
            else if (name === 'top') ctx.value.dps?.set(x => { x.top[key as keyof typeof x.top] = on; });
            else if (name === 'aiNames') setAiVoice(a => { a.names = on; });
            else if (name === 'frame') setFrame(key, on);
            else if (name === 'withSelf') updateOverlaySettings(s => { if (on) s.ccParty.withSelf = true; else delete s.ccParty.withSelf; });
            else if (name === 'safeRoom') setSafeRoom(r => { r[key === 'sayName' ? 'sayName' : 'voice'] = on; });
            else if (name === 'faith') setFaith(f => { f[key === 'outside' ? 'outside' : 'voice'] = on; });
        },
        slide: ([target, v]: [string, string]) => {
            const n = Number(v);
            if (target === 'scale') setScale(n);
            else if (target === 'alpha') setGeneral(g => { g.bg.alpha = n; });
            else if (target === 'pad') setGeneral(g => { g.bg.pad = n; });
            else if (target === 'opacity') setAlerts(a => { a.opacity = n; });
            else if (target === 'rate') setVoice(x => { x.rate = n / RATE_STEPS; });
            else if (target === 'volume') setVoice(x => { x.volume = n; });
            else if (target === 'pitch') setAiVoice(a => { a.pitch = n; });
        },
        color: ([target, v]: [string, string]) => {
            const c = hex(v);
            if (!c) return;
            const [name, key] = split(target);
            if (name === 'general') setGeneral(g => { g.bg.color = c; });
            else if (name === 'tone') setGeneral(g => { g[key as 'warn' | 'gone' | 'ok'] = c; });
            else if (name === 'alerts') setAlerts(a => { a.bg = c; });
            else if (name === 'remind') remindPatch(key, 'color', c);
            else if (name === 'alertText') setAlerts(a => { a.color = c; });
            else if (name === 'orb' && key in ORB_COLOR_NAMES) setOrbColor(key as OrbColor, c);
            else if (name === 'panel') lookPatch(key, 'bgColor', c);
        },
        resetBg, resetColors,

        member: ([name, i]: [string, string]) => {
            const c = ctx.value.members;
            if (!c) return;
            const key = MEMBER_COLS[Number(i)].key;
            c.set(name, key, !c.stored(name)[key]);
        },
        memberSort: (p: { from: number; to: number }) => ctx.value.members?.move(p.from, p.to),
        memberRemove: (name: string) => ctx.value.members?.remove(name),
        memberClear: () => ctx.value.members?.clear(),

        rows: (by: number) => ctx.value.dps?.stepRows(by),
        resetLook: () => ctx.value.dps?.resetLook(),

        look: ([id, change]: [string, string]) => lookPatch(id, ...split(change)),
        fold: (id: string) => {
            if (isField(id)) openField.value = openField.value === id ? '' : id;
            else (ctx.value.cc ?? ctx.value.cd)?.toggle(id);
        },
        resetFrame: (id: string) => {
            if (isField(id)) resetFieldLook(id);
            else (ctx.value.cc ?? ctx.value.cd)?.onReset(id);
        },
        item: ([key, change]: [string, string]) => itemPatch(key, ...split(change)),
        moveMenu,
        add: () => {
            query.value = '';
            ctx.value.cc?.openPicker({ mode: 'add' });
            ctx.value.cd?.openPicker();
        },
        pickQuery: (s: string) => { query.value = s; },
        pickView: (i: number) => { pickView.value = i; },
        pickSource: (i: number) => {
            const { cc, cd } = ctx.value;
            if (cc) cc.iconSrc.value = i === 1 ? 'skill' : 'cc';
            if (cd) cd.filter.value = i === 1 ? 'arcana' : 'all';
        },
        pick: (id: number) => {
            const p = picking.value;
            if (!p || p.markOf(id) === 'added') return;
            const { cc, cd } = ctx.value;
            cc?.onPick(id);
            cd?.onPick(id);
        },
        pickClose: closePicker,

        alertSet: ([field, value]: [string, string]) => setAlerts(a => {
            if (field === 'keep') { const n = Math.round(Number(value)); if (n >= 1) a.keep = Math.min(60, n); return; }
            const v = { size: a.fontSize, px: a.fpx };
            const next = field === 'size' ? pickSize(v, sizeOptions(ALERT_FONT_PX)[Number(value)].value, ALERT_FONT_PX) : typedSize(value, 10, 60);
            if (next) { a.fontSize = next.size; a.fpx = next.px; }
        }),
        voiceName: (i: number) => {
            const v = ctx.value.alerts?.voiceItems.value[i];
            if (v) setVoice(x => { x.voiceName = v.value; });
        },
        voiceSource: (i: number) => setVoice(x => { x.muted = i === 0; if (i) x.ai.on = i === 2; }),
        remind: ([key, change]: [string, string]) => remindPatch(key, ...split(change)),
        /** From an item to its row in 文字提醒 or 語音提醒. */
        toRow: ([way, key]: [string, string]) => {
            openPage(way === 'text' ? 'alertText' : 'alertVoice');
            detail.value = true;
            openRow.value = jump.value = key;
            keptRows.value = new Set([key]);
        },
        voiceClear: () => { void ctx.value.ai?.clear(); },
        // Cleared, the list goes back to the default voice.
        speaker: (i: number) => setAiVoice(a => { a.sid = (SPEAKERS[i] ?? defaultAiVoice()).sid; }),
        voiceModel: ([id, act]: [string, string]) => {
            const m = VOICE_MODELS.find(x => x.id === id);
            const a = ctx.value.ai;
            if (!m || !a) return;
            if (act === 'download') a.download(m.id);
            else if (act === 'remove') void a.remove(m.id);
            else a.pick(m.id);
        },
        voiceGenerate: () => { void ctx.value.ai?.generate(); },
        tryVoice: (text: string) => ctx.value.alerts?.tryVoice(text),
        tryBackup: (text: string) => ctx.value.alerts?.tryVoice(text, true),
        lead: ([id, v]: [string, string]) => { if (isSpoken(id)) setLead(id, v); },
        tryRoomName: () => ctx.value.voice?.preview(ownerCharacterName.value || '玩家名稱', DEFAULT_CC_ID, 'countdown', '', { key: ROOM_NAME }),
        tryLead: (id: string) => {
            if (!isSpoken(id)) return;
            const { lead, sound } = overlaySettings.value.mechanics[id];
            ctx.value.voice?.preview(`${id === FAITH ? '信念' : '安全屋'} ${lead} 秒`, DEFAULT_CC_ID, 'countdown', sound, { key: id });
        },
        // The window shows the dialog and answers with soundPicked or soundBig.
        soundPick: (target: string) => {
            soundError.value = { target: '', text: '' };
            soundAsk.value = { n: soundAsk.value.n + 1, target };
        },
        soundClear: (target: string) => { soundError.value = { target: '', text: '' }; setSound(target, ''); },
        soundPicked: ([target, path]: [string, string]) => {
            if (/\.wav$/i.test(path)) setSound(target, path);
            else soundError.value = { target, text: '只支援 .wav' };
        },
        soundBig: (target: string) => { soundError.value = { target, text: '檔案超過 10 MB，請選小一點的音檔' }; },
        addRule: () => ctx.value.alerts?.addRule(),
        rule: ([id, change]: [string, string]) => rulePatch(id, ...split(change)),
        ccQuery: (s: string) => { ccQuery.value = s; },
        ccPick: ccChosen,

        exportOpen: () => { stopListening(); exportOpen.value = true; void out.refresh(); },
        exportClose: () => { exportOpen.value = false; out.reset(); },
        copy: () => out.copy(),
        save: () => { file.value = { ...file.value, n: file.value.n + 1, save: true, name: shareFileName(new Date()), text: out.text.value }; },

        importOpen: () => { stopListening(); importOpen.value = true; },
        resetOpen: () => { stopListening(); clearTimeout(debounce); imp.startReset(); importOpen.value = true; },
        importClose: () => { importOpen.value = false; resetImport(); },
        importText: (s: string) => {
            imp.text.value = s;
            clearTimeout(debounce);
            debounce = setTimeout(() => { void imp.parse(s); }, 200);
        },
        importFile: () => {
            clearTimeout(debounce);
            file.value = { ...file.value, n: file.value.n + 1, save: false, name: '', text: '' };
        },
        // An empty answer means the file could not be read; too long a one is not even sent.
        fileText: (s: string) => { if (importOpen.value) void imp.parse(s, imp.claim()); },
        fileBig: () => { if (importOpen.value) imp.error.value = 'tooBig'; },
        repaste: () => imp.repaste(),
        importAll: (on: boolean) => imp.setAll('import', on),
        positionAll: (on: boolean) => imp.setAll('position', on),
        region: ([id, col]: [string, string]) => {
            const p = imp.picks[id as RegionId];
            if (col === 'import') { p.import = !p.import; imp.onImportToggle(id as RegionId); } else p.position = !p.position;
        },
        apply: () => imp.apply(),
        undo: () => imp.undo(),
    });
};
