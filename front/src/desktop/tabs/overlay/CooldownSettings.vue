<script setup lang="ts">
import { itemKey, type CooldownWho } from '@/lib/overlaySections';
import DButton from '../../ui/DButton.vue';
import DSegmented from '../../ui/DSegmented.vue';
import ArcanaChips from './ArcanaChips.vue';
import FrameBlock from './FrameBlock.vue';
import FrameLookFields from './FrameLookFields.vue';
import ItemPicker from './ItemPicker.vue';
import ItemRow from './ItemRow.vue';
import MoveMenu from './MoveMenu.vue';
import SoonChecks from './SoonChecks.vue';
import { FILTERS, useCooldownSettings, WHO } from './useCooldownSettings';

const {
    blocks, toggle, onLook, onFollow, onReset, move, itemsOf, openId, nameOf, setItem, reset, remove, setSecs,
    picking, filter, openPicker, skills, markOf, onPick,
} = useCooldownSettings();

const icon = (id: number) => `/icons/skill/${id}.png`;
</script>

<template>
  <div class="ovs-page" data-cd-page>
    <h2>技能冷卻</h2>
    <FrameBlock
      v-for="f in blocks" :key="f.id"
      :title="f.title" :summary="f.summary" :open="f.open" :data-frame="f.id"
      @toggle="toggle(f.id)" @reset="onReset(f.id)"
    >
      <template #look>
        <FrameLookFields
          :look="f.look" section="cooldown" :follow="f.follow" :main-title="blocks[0].title"
          @update:look="l => onLook(f.id, l)" @update:follow="v => onFollow(f.id, v)"
        />
      </template>
      <template #items>
          <ItemRow
            v-for="it in itemsOf(f.keys)" :key="it.skillId"
            :item-key="itemKey(it)" :icon="icon(it.skillId)" :name="nameOf(it.skillId)"
            :enabled="it.enabled" :open="openId === it.skillId"
            @toggle="openId = openId === it.skillId ? null : it.skillId"
            @reset="reset(it.skillId)" @remove="remove(it)"
            @update:enabled="v => setItem(it.skillId, x => { x.enabled = v; })"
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
              <span class="ovs-lbl">冷卻秒數</span>
              <input
                class="ovs-num" type="number" min="1" max="3600" step="0.1" :value="it.cooldownSec" data-cd-sec
                @change="e => setSecs(it.skillId, (e.target as HTMLInputElement).value)"
              > 秒
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl">顯示對象</span>
              <DSegmented :model-value="it.who" :options="WHO" data-who @update:model-value="(v: CooldownWho) => setItem(it.skillId, x => { x.who = v; })" />
            </div>
            <div class="ovs-field">
              <span class="ovs-lbl">完成提醒</span>
              <SoonChecks />
            </div>
            <div class="ovs-field top">
              <span class="ovs-lbl">自身秘法</span>
              <ArcanaChips :model-value="it.arcana" @update:model-value="v => setItem(it.skillId, x => { x.arcana = v; })" />
            </div>
          </ItemRow>
        <DButton v-if="f.kind === 'section'" size="sm" data-add @click="openPicker">＋ 新增技能</DButton>
      </template>
    </FrameBlock>
    <p class="ovs-pos">位置在「遊戲內排版編輯」調整。把 icon 拉出來就會多一塊。</p>
    <ItemPicker
      v-if="picking" title="新增技能" :items="skills" :icon-of="icon" :mark-of="markOf"
      :sources="FILTERS" :source="filter"
      @pick="onPick" @close="picking = false" @update:source="(v: string) => filter = v === 'arcana' ? 'arcana' : 'all'"
    />
  </div>
</template>

<style scoped>
.top { align-items: flex-start; }
</style>
