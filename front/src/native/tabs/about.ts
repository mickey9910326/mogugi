import { DISCORD_URL, useAbout } from '@/desktop/tabs/about/useAbout';
import { at } from '../menus';
import { tipSource } from '../tips';
import { onActions, publish } from '../view';
import type { TabSetup } from './index';

export const about: TabSetup = active => {
    const a = useAbout();
    publish('about.page', () => {
        const s = a.status.value;
        return {
            app: s ? `程式版本 v${s.current.app}` : '',
            data: !s ? '' : s.current.dataSource ? `遊戲資料 ${s.current.dataSource}` : '遊戲資料缺少',
            disabled: s?.state === 'disabled', checking: a.checking.value, copied: a.discordCopied.value,
        };
    }, { active });
    tipSource('discord', () => DISCORD_URL);
    onActions('about', {
        check: () => a.checkNow(),
        share: () => a.shareDiscord(),
        licenses: () => a.openLicenses(),
        source: () => a.openSource(),
        // The window passes the version it shows.
        versionMenu: (p: { key: string; x: number; y: number }) => a.versionMenu(at(p), p.key),
        discordMenu: (p: { x: number; y: number }) => a.discordMenu(at(p)),
    });
};
