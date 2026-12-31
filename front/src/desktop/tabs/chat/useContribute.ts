// The 貢獻資料 switch under the day list.
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { type DropsState, type DropsStatus, getDrops, putDrops } from '@/lib/dropsApi';
import { openExternal } from '@/lib/openExternal';

const DROPS_PAGE = 'https://mabinogi.moguforge.com/drops/';
export const HELP = '開啟後，mogugi 會把收到的全服上廣（副本掉寶、轉蛋、製作、開箱）送到魔古工坊的出貨紀錄。'
    + '不送聊天、密語、隊伍、公會訊息，也不送玩家廣播。網頁上名字只顯示第一個字。';

const POLL_MS = 5000;
const STATE_TEXT: Record<Exclude<DropsState, 'off'>, string> = {
    on: '上傳中',
    replay: '重播中，不會上傳',
    noServer: '還沒偵測到遊戲伺服器，暫時不上傳',
    noLicense: '沒有授權，無法上傳',
    rejected: '授權未通過，已停止上傳；重新啟動 mogugi 後會再試',
};

export function useContribute() {
    const enabled = ref<boolean | null>(null);
    const state = ref<DropsState>('off');
    const busy = ref(false);
    const stateText = computed(() => (state.value === 'off' ? '' : STATE_TEXT[state.value]));

    function apply(s: DropsStatus) {
        enabled.value = s.enabled;
        state.value = s.state ?? 'off';
    }

    async function toggle(on: boolean) {
        if (enabled.value === null || busy.value) return;
        const prev = enabled.value;
        enabled.value = on;
        busy.value = true;
        try {
            apply(await putDrops(on));
        } catch {
            enabled.value = prev;
        } finally {
            busy.value = false;
        }
    }

    async function refresh() {
        if (busy.value) return;
        try { apply(await getDrops()); } catch { /* keep the last known state */ }
    }

    let timer = 0;
    onMounted(() => {
        void refresh();
        timer = window.setInterval(() => { void refresh(); }, POLL_MS);
    });
    onUnmounted(() => window.clearInterval(timer));

    const openPage = () => openExternal(DROPS_PAGE);
    return { enabled, state, busy, stateText, toggle, openPage };
}
