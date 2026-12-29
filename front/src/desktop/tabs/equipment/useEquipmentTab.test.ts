// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { db, ownerCharacterName } from '@/store';
import { useEquipmentTab } from './useEquipmentTab';

describe('useEquipmentTab', () => {
    it('keeps the values it had while the tab is hidden', () => {
        vi.spyOn(db.value, 'getGearTable').mockResolvedValue([]);
        vi.spyOn(db.value, 'getGameVersion').mockResolvedValue(null);
        const shown = ref(true);
        const scope = effectScope();
        const tab = scope.run(() => useEquipmentTab(() => shown.value))!;
        ownerCharacterName.value = 'first';
        expect(tab.data.value.name).toBe('first');
        const before = tab.data.value;
        shown.value = false;
        ownerCharacterName.value = 'second';
        expect(tab.data.value).toBe(before);
        shown.value = true;
        expect(tab.data.value.name).toBe('second');
        scope.stop();
        ownerCharacterName.value = '';
    });
});
