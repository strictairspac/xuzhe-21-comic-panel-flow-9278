<script setup lang="ts">
import { rowTime } from '../core/workspace'
import type { PendingDraft } from '../core/types'

defineProps<{ drafts: PendingDraft[]; editable: boolean }>()
const emit = defineEmits<{ reapply: [id: string]; discard: [id: string] }>()
</script>

<template>
  <section class="panel drafts-panel" data-testid="pending-drafts">
    <div class="actions">
      <h2>待处理草稿 <StatusPill tone="warn">{{ drafts.length }}</StatusPill></h2>
    </div>
    <p class="drafts-hint">这些分格与另一标签页的提交冲突，未写入底稿。核对后可重新应用或放弃。</p>
    <ul class="draft-list">
      <li v-for="draft in drafts" :key="draft.id" class="draft-card">
        <div class="draft-head">
          <strong>{{ draft.item.name || draft.item.id }} <small>{{ draft.item.id }}</small></strong>
          <small>{{ rowTime(draft.at) }} · 标签页 {{ draft.tab }}</small>
        </div>
        <p class="draft-reason">{{ draft.reason }}</p>
        <p class="draft-values">
          草稿位置 ({{ draft.item.values.x }}, {{ draft.item.values.y }}) ·
          {{ draft.item.values.width }}×{{ draft.item.values.height }} ·
          先读「{{ draft.item.values.before || '无' }}」 · 基于版本 {{ draft.baseRev }}
        </p>
        <div v-if="editable" class="actions action-row">
          <AppButton primary class="small-button" @click="emit('reapply', draft.id)">重新应用</AppButton>
          <AppButton class="small-button" @click="emit('discard', draft.id)">放弃草稿</AppButton>
        </div>
      </li>
    </ul>
  </section>
</template>
