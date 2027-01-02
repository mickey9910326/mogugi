import { computed } from 'vue';
import { liveParty, ownerCharacterName } from '@/store';
import { memberCellDisabled, memberRows, moveMember, removeMember, setMember, storedMember, type MemberKey } from '@/lib/memberFilter';
import { overlaySettings, updateOverlaySettings } from '../../overlay/overlayLink';

export const MEMBER_COLS: { key: MemberKey; label: string }[] = [
    { key: 'all', label: '整體' }, { key: 'ccParty', label: '隊伍CC' }, { key: 'cooldown', label: '冷卻' }, { key: 'playing', label: '演奏中' },
];

export function useMemberFilter() {
    const rows = computed(() => memberRows(liveParty.value, ownerCharacterName.value));
    const stored = (name: string) => storedMember(overlaySettings.value.members, name);
    const set = (name: string, key: MemberKey, v: boolean) => updateOverlaySettings(s => { s.members = setMember(s.members, name, key, v); }, true);
    const disabled = (name: string, key: MemberKey, isSelf: boolean) =>
        memberCellDisabled(overlaySettings.value.members, name, key, isSelf, overlaySettings.value.ccParty.withSelf);
    const move = (from: number, to: number) => updateOverlaySettings(s => { s.members = moveMember(s.members, from, to); }, true);
    const remove = (name: string) => updateOverlaySettings(s => { s.members = removeMember(s.members, name); }, true);
    const clear = () => updateOverlaySettings(s => { s.members = []; }, true);
    return { rows, stored, set, disabled, move, remove, clear };
}
