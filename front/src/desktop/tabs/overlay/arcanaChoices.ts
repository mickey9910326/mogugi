import { ARCANA_NAMES } from '@/lib/arcanaTable';

export const ARCANA = Object.entries(ARCANA_NAMES).map(([id, name]) => ({ id: Number(id), name }));
export const toggleArcana = (list: number[], id: number): number[] =>
    list.includes(id) ? list.filter(x => x !== id) : [...list, id].sort((a, b) => a - b);
