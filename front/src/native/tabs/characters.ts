import { bodyText } from '@/lib/entityView';
import { slotName } from '@/lib/charSlots';
import { useCharacters } from '@/desktop/tabs/characters/useCharacters';
import { at } from '../menus';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';

type Where = { key: string; x: number; y: number };

export const characters: TabSetup = active => {
    const c = useCharacters();
    publish('characters.list', () => ({
        total: c.pcs.value.length,
        query: c.query.value,
        count: c.filtering.value ? `${c.shown.value.length}／${c.pcs.value.length}` : '',
        rows: c.shown.value.map(p => {
            const open = c.open.value.has(p.id);
            return {
                id: p.id, name: p.name, race: c.raceOf(p), guild: p.guildName ?? '', open,
                body: open ? bodyText(p.body) : '',
                equips: open ? c.equipOf(p).map(it => ({
                    pocket: it.PocketType, slot: slotName(it.PocketType), name: c.itemLabel(it),
                    chips: c.chipsOf(it).map(ch => ({ code: ch.code, raw: ch.raw, color: parseInt(ch.code.slice(1), 16) })),
                })) : [],
            };
        }),
    }), { active });

    const person = (id: string) => c.pcs.value.find(p => p.id === id);
    onActions('characters', {
        query: (s: string) => { c.query.value = s; },
        toggle: (id: string) => c.toggle(id),
        personMenu: (w: Where) => { const p = person(w.key); if (p) c.personMenu(at(w), p); },
        simul: (w: Where) => { const p = person(w.key); if (p) c.simulMenu(at(w), p); },
        itemMenu: (w: Where) => {
            const [id, pocket] = w.key.split(':');
            const p = person(id);
            const it = p && c.equipOf(p).find(i => i.PocketType === +pocket);
            if (it) c.itemMenu(at(w), it);
        },
        copyColor: (code: string) => c.copy(code, `已複製 ${code}`),
    });
};
