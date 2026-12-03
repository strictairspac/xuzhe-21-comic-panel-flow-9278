import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState, onRemoteChange } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { applyBatchMove, fingerprintOf, isRunStale, staleReasons } from '../domain/concurrency'
import type { Item, Parameters, PendingDraft, Role, Snapshot, State } from './types'

function makeTabId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().slice(0, 8)
  return Math.random().toString(36).slice(2, 10)
}

function freshState(): State {
  return { items: structuredClone(seedRecords), runs: [], handoffs: [], drafts: [], role: 'operator', tab: makeTabId() }
}

export function createWorkspace() {
  let current: State = (() => {
    const stored = readState()
    if (!stored) return freshState()
    // 每个标签页拿到独立标识，草稿里可追溯来源。
    return { ...stored, tab: stored.tab || makeTabId() }
  })()
  const observers = new Set<() => void>()

  // 其他标签页提交后，通过 storage 事件把最新底稿同步过来。
  const unsubscribe = onRemoteChange(remote => {
    // 保留本页身份，只吸收远端的业务数据。
    current = { ...remote, tab: current.tab }
    for (const refresh of observers) refresh()
  })

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function draftFrom(item: Item, baseRev: number, reason: string): PendingDraft {
    return { id: crypto.randomUUID(), item: { ...item, values: { ...item.values } }, baseRev, reason, at: new Date().toISOString(), tab: current.tab }
  }

  return {
    state: () => current,
    dispose: unsubscribe,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },

    /**
     * 单条保存：携带打开时的 rev 做乐观并发检查。
     * 同格已被另一标签页挪动时不覆盖对方，本次编辑转入待处理草稿。
     */
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error

      if (!item.id) {
        const created: Item = { ...item, id: crypto.randomUUID(), rev: 1 }
        return commit({ ...current, items: [...current.items, created] })
      }

      const existing = current.items.find(row => row.id === item.id)
      if (!existing) {
        // 该格已被另一标签页删除，编辑留草稿，不静默复活。
        const drafts = [draftFrom(item, item.rev, '该分格已被其他标签页删除，你的修改保留为草稿。'), ...current.drafts]
        return commit({ ...current, drafts })
      }
      if (existing.rev !== item.rev) {
        const reason = `该分格已被其他标签页改动（当前版本 ${existing.rev}，你基于版本 ${item.rev}），本次保存保留为待处理草稿。`
        const drafts = [draftFrom(item, item.rev, reason), ...current.drafts]
        return commit({ ...current, drafts })
      }

      const next: Item = { ...item, rev: existing.rev + 1 }
      return commit({ ...current, items: current.items.map(row => (row.id === item.id ? next : row)) })
    },

    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },

    /**
     * 成组挪动：同批里未受并发牵连的格照常保存，
     * 被其他标签页抢先改动或违反约束的格转入草稿，逐格独立判定。
     */
    moveBatch(entries: { id: string; dx: number; dy: number; baseRev: number }[]) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      if (!entries.length) return '请先勾选需要一起挪动的分格。'
      const outcome = applyBatchMove(current.items, entries, current.tab, new Date().toISOString())
      const next: State = {
        ...current,
        items: outcome.items,
        drafts: [...outcome.drafts, ...current.drafts],
      }
      const error = commit(next)
      if (error) return error
      if (outcome.applied.length && !outcome.conflicts.length) return ''
      if (!outcome.applied.length && outcome.conflicts.length) {
        return `${outcome.conflicts.length} 格未能保存，已全部转入待处理草稿。`
      }
      return `${outcome.applied.length} 格已保存，${outcome.conflicts.length} 格转入待处理草稿。`
    },

    /** 放弃一条待处理草稿。 */
    discardDraft(draftId: string) {
      return commit({ ...current, drafts: current.drafts.filter(draft => draft.id !== draftId) })
    },

    /**
     * 重新应用草稿：再次与当前底稿做版本核对。
     * 冲突仍未解除就继续留在草稿；已解除则写入并移除草稿。
     */
    reapplyDraft(draftId: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const draft = current.drafts.find(row => row.id === draftId)
      if (!draft) return '草稿已不存在。'
      const existing = current.items.find(row => row.id === draft.item.id)
      if (!existing) return '对应分格仍处于删除状态，无法重新应用。'
      const error = validateFields(fields, draft.item.values)
      if (error) return error
      // 保留草稿里编辑过的名称、分组、备注与字段值，编号沿用当前底稿，版本在现状基础上续号。
      const next: Item = { ...draft.item, id: existing.id, rev: existing.rev + 1 }
      return commit({
        ...current,
        items: current.items.map(row => (row.id === next.id ? next : row)),
        drafts: current.drafts.filter(row => row.id !== draftId),
      })
    },

    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
          inputFingerprint: '',
        }
        run.inputFingerprint = fingerprintOf(run, current.items)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },

    /** 复核单是否已因底稿变动失效。 */
    isStale(runId: string) {
      const run = current.runs.find(row => row.id === runId)
      if (!run) return false
      return isRunStale(run, current.items)
    },

    staleDetails(runId: string) {
      const run = current.runs.find(row => row.id === runId)
      return run ? staleReasons(run, current.items) : []
    },

    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      // 参审分格被删、挪动或先读要求变化后，旧复核单失效，必须重新演算。
      if (isRunStale(run, current.items)) {
        return '底稿已变动（分格删除、挪动或先读要求调整），旧复核单已失效，请重新演算后再签发。'
      }
      // 签发即冻结：把签发时刻的参审底稿完整快照固化进凭证。
      const inputIds = new Set(run.inputs.map(entry => entry.split(' · ').at(-1)))
      const frozenItems = structuredClone(current.items.filter(item => inputIds.has(item.id)))
      const handoffs = [{
        runId,
        at: new Date().toISOString(),
        note: note.trim(),
        frozenItems,
      }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
