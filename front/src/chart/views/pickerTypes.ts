export interface PickerItem { key: string; ccId: number; name: string; icon: string; note: string; tip?: string; used?: boolean }
export interface PickerSection { key: string; label?: string; items: PickerItem[] }

/** The items whose name or id contains the query; sections without any are left out. */
export function filterSections(sections: PickerSection[], query: string): PickerSection[] {
    const q = query.trim().toLowerCase();
    return sections
        .map(s => ({ ...s, items: q ? s.items.filter(i => i.name.toLowerCase().includes(q) || String(i.ccId).includes(q)) : s.items }))
        .filter(s => s.items.length);
}
