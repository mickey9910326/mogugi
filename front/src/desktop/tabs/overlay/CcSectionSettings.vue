<script setup lang="ts">
import { computed } from 'vue';
import { region } from '@/store';
import { ccIconUrl } from '@/lib/util';
import { COMPONENT_NAMES } from '@/lib/overlayComponents';
import { itemKey, type CcSectionId, type IconRef } from '@/lib/overlaySections';
import DButton from '../../ui/DButton.vue';
import DCheckbox from '../../ui/DCheckbox.vue';
import ArcanaChips from './ArcanaChips.vue';
import FrameBlock from './FrameBlock.vue';
import FrameLookFields from './FrameLookFields.vue';
import ItemPicker from './ItemPicker.vue';
import ItemRow from './ItemRow.vue';
import MoveMenu from './MoveMenu.vue';
import SoonChecks from './SoonChecks.vue';
import { LABEL_MAX, useCcSettings } from './useCcSettings';

const props = defineProps<{ section: CcSectionId }>();

const {
    blocks, toggle, onLook, onFollow, onReset, move, itemsOf, openId, cc, nameOf, isMusic, setItem, reset, remove,
    setLabel, setWarnSec, pickCtx, iconSrc, picker, openPicker, onPick,
} = useCcSettings(() => props.section);
const lookOnly = computed(() => props.section === 'burst');

const ccIcon = (id: number) => ccIconUrl(region.value, id);
const skillIcon = (id: number) => `/icons/skill/${id}.png`;
const iconUrl = (ic: IconRef) => ic.kind === 'cc' ? ccIcon(ic.id) : skillIcon(ic.id);
function onLabel(id: number, e: Event) {
    if ((e as InputEvent).isComposing) return;
    setLabel(id, (e.target as HTMLInputElement).value);
}
</script>

<template>
  <div class="ovs-page" :data-cc-page="section">
    <h2>{{ COMPONENT_NAMES[section] }}</h2>
    <FrameBlock
      v-for="f in blocks" :key="f.id"
      :title="f.title" :summary="f.summary" :open="f.open" :data-frame="f.id"
      @toggle="toggle(f.id)" @reset="onReset(f.id)"
    >
      <template #look>
        <FrameLookFields
          :look="f.look" :section="section" :follow="f.follow" :main-title="blocks[0].title"
          @update:look="l => onLook(f.id, l)" @update:follow="v => onFollow(f.id, v)"
        />
      </template>
      <template v-if="!lookOnly" #items>
          <ItemRow
            v-for="it in itemsOf(f.keys)" :key="it.id"
            :item-key="itemKey(it)" :icon="iconUrl(it.icon)" :name="nameOf(it)"
            :enabled="it.enabled" :open="openId === it.id"
            @toggle="openId = openId === it.id ? null : it.id"
            @reset="reset(it.id)" @remove="remove(it)"
            @update:enabled="v => setItem(it.id, x => { x.enabled = v; })"
          >
            <template #move>
              <MoveMenu
                :blocks="blocks.map(b => ({ id: b.id, name: b.title }))" :current="f.id"
                :can-up="f.kind !== 'unit' && f.keys.indexOf(itemKey(it)) > 0"
                :can-down="f.kind !== 'unit' && f.keys.indexOf(itemKey(it)) < f.keys.length - 1"
                :can-new="f.kind !== 'unit'"
                @move="to => move(itemKey(it), to)"
              />
            </template>
            <div class="ovs-field">
              <span class="ovs-lbl">圖示</span>
              <button type="button" class="ovs-iconpick" title="更換圖示" data-icon-pick @click="openPicker({ mode: 'icon', id: it.id })">
                <img :src="iconUrl(it.icon)" alt="">
              </button>
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl">顯示文字</span>
              <input
                class="ovs-txt" :maxlength="LABEL_MAX" :value="it.label" data-label
                @input="e => onLabel(it.id, e)" @compositionend="e => onLabel(it.id, e)"
              >
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl">監測 CC</span>
              <span v-for="id in it.ids" :key="id" class="ovs-cchip" :data-watch="id">
                <img :src="ccIcon(id)" alt="">{{ cc(id) }}
                <button
                  v-if="it.ids.length > 1 && id !== it.id" type="button" title="移除" data-watch-del
                  @click="setItem(it.id, x => { x.ids = x.ids.filter(o => o !== id); })"
                >×</button>
              </span>
              <button type="button" class="ovs-mini" data-watch-add @click="openPicker({ mode: 'alt', id: it.id })">＋</button>
            </div>
            <div v-if="isMusic(it)" class="ovs-field" data-renew-field>
              <span class="ovs-lbl">自動延續</span>
              <span v-if="it.renew" class="ovs-cchip">
                <img :src="ccIcon(it.renew)" alt="">身上有{{ cc(it.renew) }}
                <button type="button" title="取消" data-renew-del @click="setItem(it.id, x => { x.renew = 0; })">×</button>
              </span>
              <button v-else type="button" class="ovs-mini" data-renew-add @click="openPicker({ mode: 'renew', id: it.id })">＋ 指定 CC</button>
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl">到期提醒</span>
              剩 <input
                class="ovs-num" type="number" min="1" max="600" :value="it.warnSec" data-warn-sec
                @change="e => setWarnSec(it.id, (e.target as HTMLInputElement).value)"
              > 秒內
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl" />
              <DCheckbox label="高亮" :model-value="it.warnHl" data-warn-hl @update:model-value="v => setItem(it.id, x => { x.warnHl = v; })" />
              <SoonChecks />
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl">失效提醒</span>
              <DCheckbox label="高亮" :model-value="it.goneHl" data-gone-hl @update:model-value="v => setItem(it.id, x => { x.goneHl = v; })" />
              <SoonChecks />
            </div>
            <div class="ovs-field top">
              <span class="ovs-lbl">自身秘法</span>
              <ArcanaChips :model-value="it.arcana" @update:model-value="(v: number[]) => setItem(it.id, x => { x.arcana = v; })" />
            </div>
            <div v-if="section === 'ccParty'" class="ovs-field top" data-mate-arcana>
              <span class="ovs-lbl">隊友秘法</span>
              <ArcanaChips :model-value="it.mateArcana" @update:model-value="(v: number[]) => setItem(it.id, x => { x.mateArcana = v; })" />
            </div>
          </ItemRow>
        <DButton v-if="f.kind === 'section'" size="sm" data-add @click="openPicker({ mode: 'add' })">＋ 新增 CC</DButton>
      </template>
    </FrameBlock>
    <p class="ovs-pos">位置在「遊戲內排版編輯」調整。把 icon 拉出來就會多一塊。</p>
    <ItemPicker
      v-if="picker" v-bind="picker" :icon-of="picker.iconKind === 'skill' ? skillIcon : ccIcon" :source="iconSrc"
      @pick="onPick" @close="pickCtx = null" @update:source="(v: string) => iconSrc = v === 'skill' ? 'skill' : 'cc'"
    />
  </div>
</template>

<style scoped>
.top { align-items: flex-start; }
</style>
