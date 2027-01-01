// A voice of Windows by a short name: the long one it comes with is in English, whatever the voice speaks.
const REGIONS: Record<string, string> = { 'zh-TW': '台灣', 'zh-CN': '中國', 'zh-HK': '香港' };
const GENDERS: Record<string, string> = { Female: '女聲', Male: '男聲' };

export function voiceTitle(v: { name: string; lang: string; gender?: string }): string {
    const name = /^(?:Microsoft )?(.+?)(?: - .*)?$/.exec(v.name)?.[1] ?? v.name;
    return `${name}（${[GENDERS[v.gender ?? ''], REGIONS[v.lang] ?? v.lang].filter(Boolean).join('・')}）`;
}
