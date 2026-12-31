// The chart windows: each runs the rules of its web page, fed by the same hub, and
// names its views and actions `<window id>/…`.
import { computed, shallowReactive, shallowRef } from 'vue';
import { startChartHub, type ChartBus } from '@/desktop/windows/chartHub';
import { EV, type ChartData, type ChartOpts, type ChartSpec } from '@/lib/chartProtocol';
import { emitDesktop, onDesktopEvent } from '@/lib/desktopBridge';
import { conditionWindow } from './chartCondition';
import { skillWindow } from './chartSkill';
import { answerTips } from './tips';
import { onAction, publish } from './view';
import { mount } from './vue';

/** What a window's script gets: its data, and how it asks the hub for changes. */
export interface ChartLink {
    /** Goes before every view and action name. */
    prefix: string;
    props: { readonly data: ChartData | null };
    setOpts: (patch: Partial<ChartOpts>) => void;
    sendRange: (r: { min: number; max: number } | null) => void;
}

const windows = shallowReactive(new Map<string, () => void>());
export const chartsOpen = computed(() => windows.size > 0);

function localBus(): ChartBus {
    const on = new Map<string, Set<(d: unknown) => void>>();
    return {
        on: async (name, cb) => {
            if (!on.has(name)) on.set(name, new Set());
            on.get(name)!.add(cb);
            return () => { on.get(name)!.delete(cb); };
        },
        emit: (name, data) => { for (const cb of [...on.get(name) ?? []]) cb(data); },
    };
}

function open(bus: ChartBus, id: string, spec: ChartSpec, title: string): void {
    const isNew = !windows.has(id);
    // The window has to exist before its first view arrives; an open one comes to the front.
    void emitDesktop('win:chart-open', { id, kind: spec.kind, shift: windows.size - (isNew ? 0 : 1) });
    if (!isNew) return;
    const data = shallowRef<ChartData | null>(null);
    let opts: ChartOpts = {};
    const hello = () => bus.emit(EV.hello, { id, spec, opts });
    let off: (() => void) | undefined;
    const { scope } = mount(() => {
        const prefix = `${id}/`;
        const link: ChartLink = {
            prefix,
            props: { get data() { return data.value; } },
            setOpts: patch => { opts = { ...opts, ...patch }; hello(); },
            sendRange: r => bus.emit(EV.range, r),
        };
        answerTips(prefix);
        publish(`${prefix}title`, () => data.value?.title || title);
        if (spec.kind === 'skill') skillWindow(link); else conditionWindow(link);
    });
    windows.set(id, () => {
        windows.delete(id);
        scope.stop();
        off?.();
        bus.emit(EV.closed, { id });
    });
    void bus.on(EV.data, d => { if ((d as ChartData).id === id) data.value = d as ChartData; }).then(f => {
        off = f;
        if (windows.has(id)) hello(); else f?.();
    });
}

onAction('charts.closed', (id: string) => windows.get(id)?.());

/** Runs until the returned function is called, which closes the windows. */
export async function startCharts(): Promise<() => void> {
    const bus = localBus();
    const stopHub = await startChartHub(bus);
    const off = await onDesktopEvent(EV.open, raw => {
        const p = raw as { id: string; title: string; spec: string };
        open(bus, p.id, JSON.parse(p.spec) as ChartSpec, p.title);
    });
    return () => {
        off?.();
        for (const [id, close] of [...windows]) {
            close();
            void emitDesktop('win:chart-close', id);
        }
        stopHub();
    };
}
