import { expect, it } from 'vitest';
import { voiceTitle } from './voiceTitle';

it.each([
    [{ name: 'Microsoft Hanhan - Chinese (Traditional, Taiwan)', lang: 'zh-TW', gender: 'Female' }, 'Hanhan（女聲・台灣）'],
    [{ name: 'Microsoft Zhiwei - Chinese (Traditional, Taiwan)', lang: 'zh-TW', gender: 'Male' }, 'Zhiwei（男聲・台灣）'],
    [{ name: 'Microsoft Hanhan Desktop - Chinese (Taiwan)', lang: 'zh-TW', gender: 'Female' }, 'Hanhan Desktop（女聲・台灣）'],
    [{ name: 'Mei', lang: 'en-US' }, 'Mei（en-US）'],
])('%o', (v, title) => { expect(voiceTitle(v)).toBe(title); });
