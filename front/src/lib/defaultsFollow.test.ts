// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCCTracking, setTrackedCCIds } from '@/desktop/tabs/battle/ccSettings';
import { resetSkillCcModel, setSkillCcList } from '@/desktop/tabs/battle/skillCcSettings';
import { resetSkillSettings, setHpGuideStep, setShowPetSkills, toggleSkillColumn } from '@/store';
import { resetSettingsForTest, settingsStorage } from './settingsStorage';

const read = (key: string) => JSON.parse(settingsStorage.getItem(key) ?? 'null');
beforeEach(() => { resetSettingsForTest(); });

describe('settings at their default are not stored', () => {
    it('the battle options one by one', () => {
        setHpGuideStep(10);
        expect(read('config')).toEqual({ hpGuideStep: 10, seenSkillColumns: ['hitsPerMin'] });
        setShowPetSkills(true);
        toggleSkillColumn('hitsPerMin');
        resetSkillSettings();
        expect(read('config')).toEqual({ hpGuideStep: 10, seenSkillColumns: ['hitsPerMin'] });
        setHpGuideStep(25);
        expect(read('config')).toBeNull();
    });
    it('the CC lists after a reset', () => {
        setTrackedCCIds([803]);
        setSkillCcList('common', 'boss', [803]);
        expect([read('trackedDebuffCCIds'), read('skillCcModel').common.boss]).toEqual([[803], [803]]);
        resetCCTracking();
        resetSkillCcModel();
        expect(['trackedDebuffCCIds', 'chartHiddenCCIds', 'trackedSelfCCIds', 'chartHiddenSelfCCIds', 'skillCcModel'].map(read)).toEqual(Array(5).fill(null));
    });
});
