import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  const text = JSON.stringify({
    workspace: meta.title,
    run,
    handoff: handoff ?? null,
    // 已签凭证按签发时的底稿导出：frozenWorkpaper 是签发瞬间固化的参审分格，
    // 即便导出前底稿又被编辑，凭证内容也保持签发时的样子。
    frozenWorkpaper: handoff?.frozenItems ?? null,
    exportedAt: new Date().toISOString(),
  }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
