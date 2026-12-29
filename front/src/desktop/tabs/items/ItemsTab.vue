<script setup lang="ts">
import { computed, ref } from 'vue';
import { buildRows } from '@/lib/itemIndexView';
import { paginate } from '@/lib/battleRecordsView';
import { downloadCsv, sortRows } from '@/lib/csvExport';
import DAlert from '../../ui/DAlert.vue';
import DButton from '../../ui/DButton.vue';
import DIconButton from '../../ui/DIconButton.vue';
import DMenu from '../../ui/DMenu.vue';
import DMultiSelect, { type MultiItem } from '../../ui/DMultiSelect.vue';
import DPaginator from '../../ui/DPaginator.vue';
import DReorderList from '../../ui/DReorderList.vue';
import DSelect from '../../ui/DSelect.vue';
import DSpinner from '../../ui/DSpinner.vue';
import DTable from '../../ui/DTable.vue';
import DTextField from '../../ui/DTextField.vue';
import DTooltip from '../../ui/DTooltip.vue';
import ItemTip from '../../ui/ItemTip.vue';
import { useItemsTab } from './useItemsTab';

const {
    holders, loading, error, reload, entityCount, itemKindCount,
    query, queryError, entityFilter, masterFilter, storageFilter, entityNames, masterNames, storageNames,
    excludes, addExclude, removeExclude,
    visibleCols, toggleCol, colItems, onColReorder, resetCols, columns,
    deps, searchCache, sortBy, pageSize, pageSizeText, pageSizeItems, page, rangeTextOf, csvOf, rowMenu, chipMenu,
} = useItemsTab();

const toItems = (xs: string[]): MultiItem[] => xs.map(v => ({ value: v, title: v }));
const entityItems = computed(() => toItems(entityNames.value));
const masterItems = computed(() => toItems(masterNames.value));
const storageItems = computed(() => toItems(storageNames.value));
const colMenuOpen = ref(false);

const filtered = computed(() => buildRows(holders.value, {
    query: query.value,
    entity: entityFilter.value.map(String),
    master: masterFilter.value.map(String),
    storage: storageFilter.value.map(String),
    excludes: excludes.value,
    deps: deps.value,
    searchCache: searchCache.value,
}));
// The same sorted list feeds the table and the CSV export.
const sorted = computed(() => sortRows(filtered.value, sortBy.value));
const paged = computed(() => paginate(sorted.value, pageSize.value, page.value));
const rangeText = computed(() => rangeTextOf(sorted.value.length, paged.value.page));

function exportCsv() {
    const { name, text } = csvOf(sorted.value);
    downloadCsv(name, text);
}

defineExpose({ reload });
</script>

<template>
  <div class="items">
    <div class="toolbar">
      <DTextField
        v-model="query"
        class="w-query"
        clearable
        maxlength="300"
        placeholder="搜尋（名稱 / 賦予 / 細工 / ID，或 /正則/）"
        aria-label="搜尋"
        :error="queryError"
      />
      <DMultiSelect v-model="entityFilter" class="w-entity" :items="entityItems" clearable placeholder="角色" aria-label="角色" />
      <DMultiSelect v-model="masterFilter" class="w-master" :items="masterItems" clearable placeholder="Owner" aria-label="Owner" />
      <DMultiSelect v-model="storageFilter" class="w-storage" :items="storageItems" clearable placeholder="存放處" aria-label="存放處" />
      <DButton :loading="loading" data-reload @click="reload">重新整理</DButton>
      <DMenu v-model="colMenuOpen" :close-on-content-click="false">
        <template #activator>
          <DIconButton icon="mdi-view-column" title="顯示欄位" :active="colMenuOpen" />
        </template>
        <div class="col-menu">
          <DButton size="sm" data-col-reset @click="resetCols">重設</DButton>
          <DReorderList
            :items="colItems"
            checkable
            @reorder="onColReorder"
            @toggle="k => toggleCol(String(k), !visibleCols.includes(String(k)))"
          />
        </div>
      </DMenu>
      <DButton data-export @click="exportCsv">匯出 CSV</DButton>
      <span class="count" data-count>{{ entityCount }} 個實體 / {{ itemKindCount }} 種物品</span>
    </div>

    <div v-if="excludes.length" class="excludes" data-excludes>
      <span class="dim">排除：</span>
      <span
        v-for="(e, i) in excludes"
        :key="`${e.col}:${e.value}`"
        class="chip"
        data-exclude-chip
        @contextmenu="chipMenu($event, i)"
      >
        <i class="mdi mdi-minus-circle-outline" />
        <span class="ctext">{{ e.value }}</span>
        <button type="button" class="x" data-exclude-remove aria-label="移除排除" @click="removeExclude(i)">
          <i class="mdi mdi-close" />
        </button>
      </span>
      <DButton size="sm" data-exclude-clear @click="excludes = []">全部清除</DButton>
    </div>

    <DAlert v-if="error" kind="error" data-error>{{ error }}</DAlert>
    <div v-else-if="loading && !holders.length" class="sheet"><DSpinner :size="16" /></div>
    <div v-else-if="!holders.length" class="sheet" data-empty>目前沒有物品資料。</div>
    <template v-else>
      <DTable
        multi-sort
        :columns="columns"
        :rows="paged.rows"
        row-key="rid"
        :sort-by="sortBy"
        @update:sort-by="sortBy = $event"
        @row-contextmenu="rowMenu"
      >
        <template #cell-item="{ row }">
          <span class="cell">
            <DTooltip v-if="row.tip" bare placement="right" :delay="150">
              <span class="name" data-tip-name>{{ row.item }}</span>
              <template #content><ItemTip :tip="row.tip" :title="row.item" /></template>
            </DTooltip>
            <span v-else>{{ row.item }}</span>
            <button type="button" class="ex" data-ex="item" title="加入排除清單" @click.stop="addExclude('item', row.item)">
              <i class="mdi mdi-minus-circle-outline" />
            </button>
          </span>
        </template>
        <template #cell-entity="{ row }">
          <span class="cell">
            {{ row.entity }}
            <button type="button" class="ex" data-ex="entity" title="加入排除清單" @click.stop="addExclude('entity', row.entity)">
              <i class="mdi mdi-minus-circle-outline" />
            </button>
          </span>
        </template>
        <template #cell-storage="{ row }">
          <span class="cell">
            {{ row.storage }}
            <button type="button" class="ex" data-ex="storage" title="加入排除清單" @click.stop="addExclude('storage', row.storage)">
              <i class="mdi mdi-minus-circle-outline" />
            </button>
          </span>
        </template>
      </DTable>
      <div class="foot">
        <span class="dim" data-range>{{ rangeText }}</span>
        <DPaginator :page="paged.page" class="pager" :page-count="paged.pageCount" @update:page="page = $event" />
        <DSelect v-model="pageSizeText" class="w-size" :items="pageSizeItems" allow-custom placeholder="每頁筆數" aria-label="每頁筆數" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.items { padding: var(--space-3); }
.toolbar { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--space-3); margin-bottom: var(--space-3); }
.toolbar > .w-query { width: 280px; }
.toolbar > .w-entity { width: 200px; }
.toolbar > .w-master { width: 180px; }
.toolbar > .w-storage { width: 150px; }
.count { align-self: center; font-size: var(--fs-sm); color: var(--c-text-dim); white-space: nowrap; }
.dim { color: var(--c-text-dim); font-size: var(--fs-sm); }
.col-menu {
    display: flex;
    flex-direction: column;
    min-width: 200px;
    padding: var(--space-2) var(--space-3);
    gap: var(--space-2);
}
.excludes { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); }
.chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 240px;
    padding: 0 var(--space-3);
    border-radius: var(--radius);
    background: var(--c-surface-2);
    font-size: var(--fs-sm);
}
.ctext { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.x { display: inline-flex; padding: 0; border: 0; background: transparent; color: var(--c-text-dim); cursor: pointer; }
.x:hover { color: var(--c-text); }
.sheet { padding: var(--space-5); color: var(--c-text-dim); }
.cell { display: inline-flex; align-items: center; gap: var(--space-2); }
.name { border-bottom: 1px dotted var(--c-text-dim); cursor: help; }
.ex {
    display: inline-flex;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--c-text-dim);
    font-size: var(--fs-sm);
    opacity: 0;
    cursor: pointer;
    transition: opacity 0.12s;
}
.cell:hover .ex { opacity: 0.6; }
.ex:hover, .ex:focus-visible { opacity: 1; color: var(--c-err); }
.foot { display: flex; align-items: center; gap: var(--space-4); margin-top: var(--space-3); }
.foot .pager { flex: 1; }
.foot .w-size { width: 100px; }
</style>
