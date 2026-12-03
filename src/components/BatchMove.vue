<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { Item } from '../core/types'

const props = defineProps<{ items: Item[] }>()
const emit = defineEmits<{
  close: []
  apply: [entries: { id: string; dx: number; dy: number; baseRev: number }[]]
}>()

const chosen = ref<string[]>(props.items.map(item => item.id))
const delta = reactive({ dx: 0, dy: 0 })
const dialog = ref<HTMLElement>()
let previous: HTMLElement | null

onMounted(() => {
  previous = document.activeElement as HTMLElement | null
  dialog.value?.querySelector('input')?.focus()
})
onBeforeUnmount(() => { previous?.focus() })

function toggle(id: string) {
  chosen.value = chosen.value.includes(id)
    ? chosen.value.filter(value => value !== id)
    : [...chosen.value, id]
}
function submit() {
  const entries = props.items
    .filter(item => chosen.value.includes(item.id))
    .map(item => ({ id: item.id, dx: Number(delta.dx) || 0, dy: Number(delta.dy) || 0, baseRev: item.rev }))
  emit('apply', entries)
}
</script>

<template>
  <div class="edit-layer" @keydown.esc="$emit('close')">
    <section ref="dialog" class="edit-sheet" role="dialog" aria-modal="true" aria-labelledby="move-heading">
      <div class="editor-title">
        <h2 id="move-heading">成组挪动分格</h2>
        <AppButton @click="$emit('close')">关闭</AppButton>
      </div>
      <form class="form-grid" novalidate @submit.prevent="submit">
        <p class="drafts-hint">勾选要一起挪动的分格并填写统一位移。逐格做并发检查：没被另一标签页改动的照常保存，被抢先挪动的转入待处理草稿。</p>
        <div class="form-grid compact">
          <label class="field"><span>横向位移 <small>px</small></span>
            <input v-model.number="delta.dx" type="number" step="1" /></label>
          <label class="field"><span>纵向位移 <small>px</small></span>
            <input v-model.number="delta.dy" type="number" step="1" /></label>
        </div>
        <fieldset class="checklist"><legend>一起挪动的分格（{{ chosen.length }}/{{ items.length }}）</legend>
          <label v-for="item in items" :key="item.id">
            <input type="checkbox" :checked="chosen.includes(item.id)" @change="toggle(item.id)" />
            {{ item.name }} <small>{{ item.id }} · 版本 {{ item.rev }}</small>
          </label>
        </fieldset>
        <div class="actions action-row">
          <AppButton primary type="submit" :disabled="!chosen.length">一起挪动</AppButton>
        </div>
      </form>
    </section>
  </div>
</template>
