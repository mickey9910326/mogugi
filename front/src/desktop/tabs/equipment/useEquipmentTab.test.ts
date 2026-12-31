// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { db, ownerCharacterName, ownerComboCard, ownerStats } from '@/store';
import type { ownerPanel } from '@/protocols';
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

    it('starts at the weapon set in use until the player picks one', () => {
        vi.spyOn(db.value, 'getGearTable').mockResolvedValue([]);
        vi.spyOn(db.value, 'getGameVersion').mockResolvedValue(null);
        const scope = effectScope();
        const tab = scope.run(() => useEquipmentTab())!;
        const use = (weaponSet?: 0 | 1) => { ownerStats.value = { level: 1, ...(weaponSet !== undefined && { weaponSet }) } as ownerPanel; };
        ownerCharacterName.value = 'first';
        expect(tab.weaponSet.value).toBe(0); // not read
        use(1);
        expect(tab.weaponSet.value).toBe(1);
        use(0);
        expect(tab.weaponSet.value).toBe(0);
        tab.weaponSet.value = 1;
        expect(tab.weaponSet.value).toBe(1);
        use(1); use(0);
        expect(tab.weaponSet.value).toBe(1); // the pick stays
        ownerCharacterName.value = 'second';
        expect(tab.weaponSet.value).toBe(0); // another character
        scope.stop();
        ownerCharacterName.value = ''; ownerStats.value = null;
    });

    it('keeps the card and the weapon set of the last refresh with auto-update off', async () => {
        const scope = effectScope();
        const tab = scope.run(() => useEquipmentTab())!;
        const read = (weaponSet: 0 | 1, skill: number) => {
            ownerStats.value = { level: 1, weaponSet } as ownerPanel;
            ownerComboCard.value = [{ skill, bonus: 0 }];
        };
        const shown = () => [tab.weaponSet.value, tab.gearInput.value.comboCard?.[0].skill];
        read(1, 11);
        tab.autoFetch.value = false;
        await nextTick();
        read(0, 22);
        expect(shown()).toEqual([1, 11]);
        tab.refresh();
        expect(shown()).toEqual([0, 22]);
        tab.autoFetch.value = true;
        await nextTick();
        scope.stop();
        ownerStats.value = null; ownerComboCard.value = null;
    });

    it('hands the combo card to the gear code', () => {
        const scope = effectScope();
        const tab = scope.run(() => useEquipmentTab())!;
        ownerComboCard.value = [{ skill: 1, bonus: 0 }];
        expect(tab.gearInput.value.comboCard).toEqual([{ skill: 1, bonus: 0 }]);
        scope.stop();
        ownerComboCard.value = null;
    });
});
