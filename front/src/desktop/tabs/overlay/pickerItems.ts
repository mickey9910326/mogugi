export interface PickerItem { id: number; name: string; sub?: string }
export type PickerMark = '' | 'added' | 'cur';
export const PICKER_TAG: Record<PickerMark, string> = { '': '', added: '已加入', cur: '使用中' };

export function searchPicks(items: PickerItem[], query: string): PickerItem[] {
    const s = query.trim();
    return s ? items.filter(x => x.name.includes(s) || String(x.id).includes(s)) : items;
}
