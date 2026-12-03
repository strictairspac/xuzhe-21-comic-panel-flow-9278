<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import type { StaleDetail } from '../domain/concurrency'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const stale = computed(() => (run.value ? workspace.isStale(run.value.id) : false))
const reasons = computed<StaleDetail[]>(() => (run.value ? workspace.staleDetails(run.value.id) : []))
function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}
function sign() {
  if (!run.value) return
  error.value = workspace.sign(run.value.id, note.value)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="检查输入快照和演算结论。底稿变动后旧复核单失效，需重新演算才可签发。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong>
            <small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入
              <StatusPill v-if="workspace.isStale(row.id)" tone="warn">已失效</StatusPill>
            </small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2>
            <StatusPill v-if="signed" tone="good">已签发</StatusPill>
            <StatusPill v-else-if="stale" tone="warn">复核单失效</StatusPill>
            <StatusPill v-else tone="neutral">待签发</StatusPill>
          </div>

          <div v-if="stale && !signed" class="stale-box" data-testid="stale-warning">
            <p>参审分格自演算后发生变动，旧复核单不能签发，请重新运行演算。</p>
            <ul>
              <li v-for="(reason, index) in reasons" :key="index"><strong>{{ reason.label }}</strong>：{{ reason.detail }}</li>
            </ul>
            <RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}重新演算 →</RouterLink>
          </div>

          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer' || stale" /></label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer' || stale" @click="sign">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!signed && !stale && app.state.role !== 'reviewer'">请切换到复核员签发。</p>

          <div v-if="signed" class="frozen-box">
            <h3>签发时冻结的底稿（{{ signed.frozenItems.length }} 格）</h3>
            <p class="drafts-hint">凭证导出按下列签发时刻的分格数据，不随后续编辑变化。</p>
            <ul class="frozen-list">
              <li v-for="item in signed.frozenItems" :key="item.id">
                {{ item.name }} <small>{{ item.id }}</small> ·
                ({{ item.values.x }}, {{ item.values.y }}) ·
                {{ item.values.width }}×{{ item.values.height }} · 先读「{{ item.values.before || '无' }}」
              </li>
            </ul>
          </div>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
