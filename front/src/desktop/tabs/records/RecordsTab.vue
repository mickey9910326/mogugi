<script setup lang="ts">
import { recordsItemFilter } from '@/lib/recordsItemFilter';
import DButton from '../../ui/DButton.vue';
import DIconButton from '../../ui/DIconButton.vue';
import DSelect from '../../ui/DSelect.vue';
import DMenu from '../../ui/DMenu.vue';
import DReorderList from '../../ui/DReorderList.vue';
import DTable from '../../ui/DTable.vue';
import DPaginator from '../../ui/DPaginator.vue';
import DDateTimeField from '../../ui/DDateTimeField.vue';
import DSpinner from '../../ui/DSpinner.vue';
import RecordRow from './RecordRow.vue';
import RecordDetail from './RecordDetail.vue';
import { statKey } from '@/lib/battleFilter';
import { useRecordsTab } from './useRecordsTab';

const {
    battles, loading, error, codeFilter, bossFilter, playerFilter, clearedFilter, clientFromFilter, clientToFilter,
    fromInput, toInput, pageSizeText, page, CLEARED_ITEMS, codeItems, playerItems, bossItems,
    clientItems, pageSizeItems, reload, rows, itemChipName, fileCount, sizeText, paged, stats,
    colMenuOpen, colItems, onColReorder, onColToggle, columns, sortBy, onSortBy, expanded, toggleExpand,
    noteDraft, saveNote, loadingFile, loadRecord, revealRecord, armedKey, onDeleteClick, rowMenu, copyGear, openGear,
} = useRecordsTab();
defineExpose({ reload });
</script>

<template>
  <div class="records">
    <div class="toolbar">
      <DSelect v-model="codeFilter" class="w-code" :items="codeItems" clearable placeholder="副本" aria-label="副本" />
      <DSelect v-model="bossFilter" class="w-boss" :items="bossItems" clearable placeholder="BOSS 名稱" aria-label="BOSS 名稱" />
      <DSelect v-model="playerFilter" class="w-player" :items="playerItems" clearable placeholder="角色" aria-label="角色" />
      <DSelect v-model="clearedFilter" class="w-cleared" :items="CLEARED_ITEMS" clearable placeholder="通關" aria-label="通關" />
      <DSelect v-model="pageSizeText" class="w-size" :items="pageSizeItems" allow-custom placeholder="顯示列數" aria-label="顯示列數" />
      <DDateTimeField v-model="fromInput" label="從" data-from />
      <DDateTimeField v-model="toInput" label="到" data-to />
      <label class="ver"><span>版本從</span>
        <DSelect v-model="clientFromFilter" class="w-client" :items="clientItems" clearable aria-label="版本從" />
      </label>
      <label class="ver"><span>版本到</span>
        <DSelect v-model="clientToFilter" class="w-client" :items="clientItems" clearable aria-label="版本到" />
      </label>
      <span class="grow" />
      <DIconButton icon="mdi-refresh" title="重新整理" :disabled="loading" @click="reload" />
      <DMenu v-model="colMenuOpen" :close-on-content-click="false">
        <template #activator>
          <DIconButton icon="mdi-view-column" title="顯示欄位" :active="colMenuOpen" />
        </template>
        <div class="col-menu">
          <DReorderList :items="colItems" checkable @reorder="onColReorder" @toggle="onColToggle" />
        </div>
      </DMenu>
      <div class="count" data-count>
        <div>{{ rows.length }}場戰鬥</div>
        <div>{{ fileCount }}個檔案</div>
        <div data-size>檔案大小 {{ sizeText }}</div>
      </div>
    </div>

    <div v-if="recordsItemFilter !== null" class="chips">
      <span class="chip" data-item-chip role="button" tabindex="0" @click="recordsItemFilter = null" @keydown.enter="recordsItemFilter = null">
        只看開到 {{ itemChipName }} 的場次 ✕
      </span>
    </div>
    <div v-if="error" class="sheet" data-error>{{ error }}</div>
    <div v-else-if="loading && !battles.length" class="sheet"><DSpinner :size="16" /></div>
    <div v-else-if="!loading && battles.length === 0" class="sheet" data-empty>
      目前沒有戰鬥紀錄，只有白名單內的副本會被記錄（舊版紀錄不會列在這裡）。
    </div>
    <template v-else>
      <DTable
        :columns="columns"
        :rows="paged.rows"
        row-key="key"
        :sort-by="sortBy"
        :expanded-keys="expanded"
        @update:sort-by="onSortBy"
        @row-contextmenu="rowMenu"
      >
        <template v-for="c in columns.filter(c => c.key !== 'actions')" :key="c.key" #[`cell-${c.key}`]="{ row }">
          <RecordRow :row="row" :col="c.key" :stat="stats.get(statKey(row))" />
        </template>
        <template #cell-actions="{ row }">
          <span class="actions">
            <DIconButton
              icon="mdi-chevron-down" title="隊友與筆記" data-act="expand"
              :active="expanded.includes(row.key)" @click="toggleExpand(row.key)"
            />
            <DIconButton icon="mdi-folder-open" title="開啟檔案位置" data-act="reveal" @click="revealRecord(row.file)" />
            <DIconButton
              icon="mdi-chart-box" title="載入並切到戰鬥分頁" data-act="load"
              :disabled="loadingFile === row.file" @click="loadRecord(row.file)"
            />
            <DIconButton
              v-if="armedKey !== row.file" icon="mdi-delete-outline" title="刪除（移到資源回收桶）"
              data-act="delete" @click="onDeleteClick(row.file)"
            />
            <DButton
              v-else variant="danger" size="sm" data-act="confirm-delete"
              title="再按一次確認刪除（整個檔案，含同場其他王戰）" @click="onDeleteClick(row.file)"
            >確認刪除</DButton>
          </span>
        </template>
        <template #expanded="{ row }">
          <RecordDetail
            :row="row"
            :draft="noteDraft[row.file]"
            @update:draft="noteDraft[row.file] = $event"
            @save="saveNote(row.file, $event)"
            @copy-gear="copyGear(row)"
            @open-gear="openGear(row)"
          />
        </template>
      </DTable>
      <DPaginator :page="paged.page" class="pager" :page-count="paged.pageCount" @update:page="page = $event" />
    </template>
  </div>
</template>

<style scoped>
.records { padding: var(--space-3); }
.chips { margin-bottom: var(--space-3); }
.chip {
  display: inline-block; padding: 2px 10px; border-radius: 12px; cursor: pointer; font-size: var(--fs-sm);
  background: var(--c-surface-2); border: 1px solid var(--c-line);
}
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); }
.toolbar > .w-code { width: 170px; }
.toolbar > .w-boss { width: 160px; }
.toolbar > .w-player { width: 130px; }
.toolbar > .w-cleared { width: 110px; }
.toolbar > .w-size { width: 100px; }
.ver { display: inline-flex; align-items: center; gap: var(--space-2); font-size: var(--fs-xs); color: var(--c-text-dim); white-space: nowrap; }
.ver > .w-client { width: 100px; }
.grow { flex: 1; }
.count { font-size: var(--fs-xs); color: var(--c-text-dim); line-height: 1.2; white-space: nowrap; }
.col-menu { min-width: 160px; padding: var(--space-1) 0; }
.sheet { padding: var(--space-5); color: var(--c-text-dim); }
.actions { display: inline-flex; align-items: center; gap: var(--space-2); white-space: nowrap; }
.pager { margin-top: var(--space-3); }
</style>
