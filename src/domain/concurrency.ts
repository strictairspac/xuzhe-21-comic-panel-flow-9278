import type { Item, PendingDraft, Snapshot } from '../core/types'
import { validateFields } from '../core/validation'
import { fields } from './records'

/**
 * 参审分格指纹：只覆盖影响读序演算的字段——
 * 位置（x/y/宽/高）与手动先读要求。备注、名称等改动不会让复核单失效。
 */
export function panelFingerprint(item: Item): string {
  const v = item.values
  return [v.x, v.y, v.width, v.height, String(v.before ?? '').trim()].join('|')
}

/** 演算单里保存的输入形如「随铃声入巷 · P12-B」，取分隔后的编号。 */
export function runInputIds(run: Snapshot): string[] {
  return run.inputs.map(entry => entry.split(' · ').at(-1) ?? entry)
}

/** 演算时刻的参审指纹，按编号排序后拼接，保证同一底稿得到同一字符串。 */
export function fingerprintOf(run: Snapshot, items: Item[]): string {
  const byId = new Map(items.map(item => [item.id, item]))
  return runInputIds(run)
    .map(id => byId.get(id))
    .filter((item): item is Item => Boolean(item))
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(item => `${item.id}:${panelFingerprint(item)}`)
    .join(';;')
}

export type StaleDetail = { kind: 'deleted' | 'moved' | 'before'; label: string; detail: string }

/**
 * 对照当前底稿列出复核单失效原因：参审分格被删除、位置变化、先读要求变化。
 * 任何一项存在即需重新演算才可签发。
 */
export function staleReasons(run: Snapshot, items: Item[]): StaleDetail[] {
  const byId = new Map(items.map(item => [item.id, item]))
  const reasons: StaleDetail[] = []
  for (const id of runInputIds(run)) {
    const current = byId.get(id)
    if (!current) {
      reasons.push({ kind: 'deleted', label: id, detail: `参审分格 ${id} 已从底稿删除，旧复核单不再覆盖当前页。` })
      continue
    }
    const oldEntry = run.inputFingerprint
      .split(';;')
      .find(part => part.startsWith(id + ':'))
    if (!oldEntry) continue
    const oldValues = oldEntry.slice(id.length + 1).split('|')
    const [oldX, oldY, oldW, oldH, oldBefore] = oldValues
    const v = current.values
    const label = `${current.name}（${id}）`
    const positionChanged = String(v.x) !== oldX || String(v.y) !== oldY
      || String(v.width) !== oldW || String(v.height) !== oldH
    if (positionChanged) {
      reasons.push({
        kind: 'moved', label,
        detail: `${label}位置/尺寸已改为 (${v.x}, ${v.y}) ${v.width}×${v.height}，演算时为 (${oldX}, ${oldY}) ${oldW}×${oldH}。`,
      })
    }
    const nowBefore = String(v.before ?? '').trim()
    if (nowBefore !== oldBefore) {
      reasons.push({
        kind: 'before', label,
        detail: `${label}的先读要求由「${oldBefore || '无'}」改为「${nowBefore || '无'}」，优先图需要重算。`,
      })
    }
  }
  return reasons
}

/** 旧复核单是否已失效（参审格删除、挪动或先读要求变化）。 */
export function isRunStale(run: Snapshot, items: Item[]): boolean {
  // 参审编号缺失（被删）或指纹对不上，都算失效。
  if (runInputIds(run).some(id => !items.some(item => item.id === id))) return true
  return fingerprintOf(run, items) !== run.inputFingerprint
}

export type BatchMoveEntry = { id: string; dx: number; dy: number; baseRev: number }
export type BatchOutcome = {
  items: Item[]
  drafts: PendingDraft[]
  applied: Item[]
  conflicts: { item: Item; reason: string }[]
}

/**
 * 成组挪动：逐格基于各自的 baseRev 做乐观并发检查。
 * - 未被其他标签页改动的格照常保存，rev 加一；
 * - 已被别人挪动/删除的格不写入，连同本次移动结果留在待处理草稿里；
 * - 目标位置违反字段约束时同样退回草稿，不牵连同批其他格。
 */
export function applyBatchMove(
  current: Item[],
  moves: BatchMoveEntry[],
  tab: string,
  at: string,
): BatchOutcome {
  const byId = new Map(current.map(item => [item.id, item]))
  const items = current.slice()
  const drafts: PendingDraft[] = []
  const applied: Item[] = []
  const conflicts: BatchOutcome['conflicts'] = []

  for (const move of moves) {
    const existing = byId.get(move.id)
    if (!existing) {
      conflicts.push({
        item: { id: move.id, name: move.id, group: '', values: {}, note: '', rev: move.baseRev },
        reason: '分格已被其他标签页删除，无法挪动。',
      })
      continue
    }

    const candidate: Item = {
      ...existing,
      values: {
        ...existing.values,
        x: Number(existing.values.x) + move.dx,
        y: Number(existing.values.y) + move.dy,
      },
    }

    if (existing.rev !== move.baseRev) {
      const reason = `该格在你打开后已被其他标签页改动（当前版本 ${existing.rev}，你基于版本 ${move.baseRev}），本次挪动转入草稿。`
      drafts.push({ id: crypto.randomUUID(), item: { ...candidate, rev: move.baseRev }, baseRev: move.baseRev, reason, at, tab })
      conflicts.push({ item: existing, reason })
      continue
    }

    const invalid = validateFields(fields, candidate.values)
    if (invalid) {
      drafts.push({ id: crypto.randomUUID(), item: { ...candidate, rev: move.baseRev }, baseRev: move.baseRev, reason: invalid, at, tab })
      conflicts.push({ item: existing, reason: invalid })
      continue
    }

    const next: Item = { ...candidate, rev: existing.rev + 1 }
    const index = items.findIndex(row => row.id === move.id)
    items[index] = next
    byId.set(move.id, next)
    applied.push(next)
  }

  return { items, drafts, applied, conflicts }
}
