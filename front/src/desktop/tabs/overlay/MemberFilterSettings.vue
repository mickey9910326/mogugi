<script setup lang="ts">
import { ref } from 'vue';
import { ownerCharacterName } from '@/store';
import { overlaySettings } from '../../overlay/overlayLink';
import DCheckbox from '../../ui/DCheckbox.vue';
import { MEMBER_COLS as COLS, useMemberFilter } from './useMemberFilter';

const { rows, stored, set, disabled, move, remove } = useMemberFilter();

const dragIdx = ref(-1);
function onDragStart(e: DragEvent, i: number) {
    dragIdx.value = i;
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
}
// Live reorder while hovering, like DReorderList.
function onDragOver(e: DragEvent, i: number) {
    e.preventDefault();
    const from = dragIdx.value;
    if (from < 0 || from === i) return;
    move(from, i);
    dragIdx.value = i;
}
</script>

<template>
  <div class="ovs-box" data-party-members>
    <h3>當前隊友</h3>
    <div class="mf-grid mf-head">
      <span class="mf-name">角色</span>
      <span v-for="c in COLS" :key="c.key" class="mf-cell">{{ c.label }}</span>
    </div>
    <div v-for="r in rows" :key="r.name" class="mf-grid" data-member-row>
      <span class="mf-name">{{ r.name }}<template v-if="r.isSelf">（自身）</template></span>
      <span v-for="c in COLS" :key="c.key" class="mf-cell">
        <DCheckbox
          :model-value="stored(r.name)[c.key]" :disabled="disabled(r.name, c.key, r.isSelf)"
          :data-cell="c.key" :aria-label="`${r.name} ${c.label}`"
          @update:model-value="(v: boolean) => set(r.name, c.key, v)"
        />
      </span>
    </div>
    <p v-if="!rows.length" class="ovs-dim">沒有隊伍</p>
  </div>
  <div class="ovs-box" data-filtered-members>
    <h3>已過濾角色</h3>
    <div
      v-for="(m, i) in overlaySettings.members" :key="m.name"
      class="mf-grid mf-filtered" :class="{ dragging: dragIdx === i }" data-filtered-row draggable="true"
      @dragstart="onDragStart($event, i)" @dragover="onDragOver($event, i)" @drop.prevent @dragend="dragIdx = -1"
    >
      <span class="mf-name"><span class="mf-handle">⠿</span>{{ m.name }}</span>
      <span v-for="c in COLS" :key="c.key" class="mf-cell">
        <DCheckbox
          :model-value="m[c.key]" :disabled="disabled(m.name, c.key, m.name === ownerCharacterName)"
          :data-cell="c.key" :aria-label="`${m.name} ${c.label}`"
          @update:model-value="(v: boolean) => set(m.name, c.key, v)"
        />
      </span>
      <button type="button" class="ovs-mini" data-member-delete @click="remove(m.name)">刪除</button>
    </div>
    <p v-if="!overlaySettings.members.length" class="ovs-dim">沒有已過濾的角色</p>
  </div>
</template>

<style scoped>
.mf-grid { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, 56px); align-items: center; font-size: var(--fs-sm); }
.mf-filtered { grid-template-columns: minmax(0, 1fr) repeat(3, 56px) auto; gap: 0; cursor: grab; user-select: none; }
.mf-filtered.dragging { background: var(--c-surface-2); opacity: 0.5; }
.mf-head { color: var(--c-text-dim); font-size: var(--fs-xs); }
.mf-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-handle { margin-right: var(--space-2); color: var(--c-text-dim); }
.mf-cell { display: flex; justify-content: center; }
</style>
