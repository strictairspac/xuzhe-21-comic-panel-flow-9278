import { meta } from './workspace'
import type { Item, Role, State } from './types'

const key = meta.slug + ':workspace:v1'

function withRevisions(items: unknown): Item[] {
  if (!Array.isArray(items)) return []
  return items.map(raw => {
    const item = raw as Item
    return { ...item, rev: Number.isInteger(item.rev) ? item.rev : 0 }
  })
}

/** 兼容早期没有版本号、草稿队列和标签页标识的本地数据。 */
function normalize(data: Partial<State>): State | undefined {
  if (!Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
  const role = data.role as Role
  if (!['operator', 'reviewer', 'reader'].includes(role)) return
  return {
    items: withRevisions(data.items),
    runs: data.runs,
    handoffs: data.handoffs.map(handoff => ({
      runId: handoff.runId,
      at: handoff.at,
      note: handoff.note,
      frozenItems: Array.isArray(handoff.frozenItems) ? withRevisions(handoff.frozenItems) : [],
    })),
    drafts: Array.isArray(data.drafts) ? data.drafts : [],
    role,
    tab: typeof data.tab === 'string' && data.tab ? data.tab : '',
  }
}

export function readState(): State | undefined {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<State>)
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}

/** 其他标签页写入同一站点存储时触发，当前标签页据此拉取最新底稿。 */
export function onRemoteChange(handle: (state: State) => void) {
  const listener = (event: StorageEvent) => {
    if (event.key !== key || !event.newValue) return
    try {
      const state = normalize(JSON.parse(event.newValue) as Partial<State>)
      if (state) handle(state)
    } catch {
      /* 远端写入了无法解析的数据，忽略本次同步 */
    }
  }
  window.addEventListener('storage', listener)
  return () => window.removeEventListener('storage', listener)
}
