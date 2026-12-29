import { COMPONENT_NAMES } from '@/lib/overlayComponents';
import type { SectionId } from '@/lib/overlaySections';

export const followOptions = (section: SectionId, mainTitle?: string) => [
    { value: 'follow', label: `跟『${mainTitle ?? COMPONENT_NAMES[section]}』一樣` }, { value: 'own', label: '自訂' },
];
export const namesOptions = (section: SectionId) => section === 'ccParty'
    ? [{ value: 'label', label: '文字' }, { value: 'member', label: '隊友名' }, { value: 'none', label: '無' }]
    : [{ value: 'label', label: '文字' }, { value: 'none', label: '無' }];
export const CD_NAMES = [{ value: 'on', label: '玩家名稱' }, { value: 'off', label: '不顯示' }];
export const ARRANGE = [{ value: 'flow', label: '平鋪' }, { value: 'byMember', label: '依隊友排列' }];
export const GAP = [{ value: 'keep', label: '留空對齊' }, { value: 'pack', label: '往左補齊' }];
