<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta } from '../core/workspace'
import { groupNames, matchingRecords } from '../core/records'
import { emptyRecord } from '../core/validation'
import type { Item } from '../core/types'
import { fields } from '../domain/records'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead.vue'
import RecordTable from '../components/RecordTable.vue'
import RecordEditor from '../components/RecordEditor.vue'
import BatchMove from '../components/BatchMove.vue'
import PendingDrafts from '../components/PendingDrafts.vue'

const app = useWorkspace()
const query = ref('')
const group = ref('')
const edited = ref<Item>()
const moving = ref(false)
const error = ref('')
const editable = computed(() => app.state.role === 'operator')
const visible = computed(() => matchingRecords(app.state.items, query.value, group.value))

function handleBatch(entries: { id: string; dx: number; dy: number; baseRev: number }[]) {
  error.value = workspace.moveBatch(entries)
  if (!error.value) moving.value = false
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[1]" hint="筛选本批资料。多标签页同时改动时，冲突的分格会留在待处理草稿，其余照常保存。">
      <AppButton v-if="editable" @click="moving = true">成组挪动</AppButton>
      <AppButton v-if="editable" primary @click="edited = emptyRecord(fields)">新增记录</AppButton>
    </SectionHead>
    <p v-if="error" class="feedback" role="alert">{{ error }}</p>
    <section class="panel">
      <div class="filters">
        <label class="field"><span>搜索记录</span><input v-model="query" type="search" placeholder="名称、分组、备注或字段值" /></label>
        <label class="field"><span>分组</span><select v-model="group"><option value="">全部分组</option>
          <option v-for="name in groupNames(app.state.items)" :key="name">{{ name }}</option></select>
        </label>
        <small>{{ visible.length }} / {{ app.state.items.length }} 条</small>
      </div>
      <RecordTable :items="visible" :fields="fields" :editable="editable" @edit="edited = $event" />
    </section>
    <PendingDrafts v-if="app.state.drafts.length" class="drafts-block" :drafts="app.state.drafts" :editable="editable"
      @reapply="error = workspace.reapplyDraft($event)" @discard="workspace.discardDraft($event)" />
    <RecordEditor v-if="edited && editable" :source="edited" :on-save="workspace.save" :on-remove="workspace.remove" @close="edited = undefined" />
    <BatchMove v-if="moving" :items="app.state.items" @close="moving = false" @apply="handleBatch" />
  </main>
</template>
