// lib/gameData for the native build: names are read from the database when first asked for,
// so the 80,000 rows of the name tables never sit in memory.
import { markRaw, type Ref } from 'vue';
import {
    raceNameMap, skillNameMap, playerSkillIds, condNameMap, itemNameMap,
    enchantNameMap, enchantInfoMap, metalwareMap, manualFormMap, itemUpgradeMap, db,
} from '@/store';
import { query } from './sqliteDb';

type Row = Record<string, unknown>;

/** A read-only id → value record over one table; listing its keys reads the whole table once. */
function lazyTable<T>(table: string, columns: string, make: (r: Row) => T, extra: Record<number, T> = {}): Record<number, T> {
    const known: Record<string, T | undefined> = { ...extra };
    let all: string[] | null = null;
    const get = (id: string): T | undefined => {
        if (id in known || all) return known[id];
        const row = query<Row>(`SELECT ${columns} FROM ${table} WHERE id = ?`, [+id])[0];
        return known[id] = row && make(row);
    };
    const list = () => {
        if (!all) {
            for (const r of query<Row>(`SELECT ${columns} FROM ${table} ORDER BY id`)) known[String(r.id)] ??= make(r);
            all = Object.keys(known).filter(k => known[k] !== undefined);
        }
        return all;
    };
    const isId = (k: string | symbol): k is string => typeof k === 'string' && /^\d+$/.test(k);
    return markRaw(new Proxy({} as Record<number, T>, {
        get: (_, k) => (isId(k) ? get(k) : undefined),
        has: (_, k) => isId(k) && get(k) !== undefined,
        ownKeys: list,
        getOwnPropertyDescriptor: (_, k) => (isId(k) && get(k) !== undefined
            ? { value: get(k), enumerable: true, configurable: true } : undefined),
    }));
}

const withId = (r: Row) => `${r.name} ${r.id}`;
const num = (v: unknown, d: number) => (v as number | null) ?? d;

function put<T>(to: Ref<Record<number, T>>, table: string, columns: string, make: (r: Row) => T, extra?: Record<number, T>) {
    try {
        query(`SELECT ${columns} FROM ${table} LIMIT 1`);
        to.value = lazyTable(table, columns, make, extra);
    } catch (e) {
        console.warn(`table ${table} unavailable (old or missing gamedata)`, e);
    }
}

export async function loadOverlayNames(): Promise<boolean> {
    // The database lacks 7615's own name.
    put(raceNameMap, 'race', 'id, name', withId, { 7615: '雷楠的米勒：悔恨 7615' });
    put(skillNameMap, 'skill', 'id, name', r => r.name as string);
    put(condNameMap, 'character_condition', 'id, name', withId);
    try { query('SELECT 1 FROM race LIMIT 1'); return true; } catch { return false; }
}

export async function loadNameMaps(): Promise<boolean> {
    const ok = await loadOverlayNames();
    put(itemNameMap, 'item', 'id, name', withId);
    put(enchantNameMap, 'optionset', 'id, name', r => r.name as string);
    put(enchantInfoMap, 'optionset', 'id, name, level, description', r => (
        { name: r.name as string, level: r.level as number | null, desc: r.description as string | null }));
    put(metalwareMap, 'metalware_ability', 'id, name, initial_value, value_per_level, base_max_level, standard, is_float, sub_desc', r => ({
        name: r.name as string, init: num(r.initial_value, 0), per: num(r.value_per_level, 0), max: num(r.base_max_level, 0),
        standard: num(r.standard, 1), isFloat: r.is_float === 1, subDesc: (r.sub_desc as string | null) ?? '增加',
    }));
    put(manualFormMap, 'manual_form', 'id, name, product_item_id, level', r => (
        { name: r.name as string, productItemId: r.product_item_id as number | null, level: r.level as number | null }));
    put(itemUpgradeMap, 'item_upgrade', 'id, name, description', r => ({ name: r.name as string, desc: r.description as string | null }));
    try { playerSkillIds.value = new Set(await db.value.getPlayerSkillIds()); } catch { playerSkillIds.value = new Set(); }
    return ok;
}
