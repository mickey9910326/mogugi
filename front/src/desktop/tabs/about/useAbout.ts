// Actions of the 關於 tab, shared by the Vue tab and the native UI.
import { ref } from 'vue';
import { copyWithFallback } from '@/lib/captureStatus';
import { openExternal } from '@/lib/openExternal';
import { useUpdateStatus } from '@/lib/updateStatus';
import { useContextMenu } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';

export const DISCORD_URL = 'https://discord.gg/pJQsN4HgsD';
export const SOURCE_URL = 'https://github.com/mickey9910326/mogugi';

export function useAbout() {
    const ctx = useContextMenu();
    const toast = useToast();
    const { status, check } = useUpdateStatus();
    const checking = ref(false);
    async function checkNow() {
        checking.value = true;
        const s = await check();
        checking.value = false;
        if (!s || s.state === 'error') toast.show('檢查更新失敗');
        else if (s.state !== 'available') toast.show('已是最新版本');
    }

    async function copy(text: string) {
        toast.show(await copyWithFallback(text) === 'copied' ? '已複製' : '複製失敗');
    }
    const discordCopied = ref(false);
    async function shareDiscord() {
        if (await copyWithFallback(DISCORD_URL) === 'copied') {
            discordCopied.value = true;
            setTimeout(() => { discordCopied.value = false; }, 2000);
        } else toast.show('複製失敗');
    }
    function versionMenu(e: MouseEvent, version: string) {
        ctx.open(e, [{ label: '複製版本', action: () => copy(`mogugi v${version}`) }]);
    }
    function discordMenu(e: MouseEvent) {
        ctx.open(e, [{ label: '複製 Discord 連結', action: () => copy(DISCORD_URL) }]);
    }
    const openLicenses = () => openExternal(`http://${location.host}/licenses.txt`);
    const openSource = () => openExternal(SOURCE_URL);

    return { openLicenses, openSource, status, checking, checkNow, discordCopied, shareDiscord, versionMenu, discordMenu };
}
