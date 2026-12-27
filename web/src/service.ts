import { demoAsset, offlineDemo } from './assets'
import type { Finding, Rule, Version, User, Report } from './types'
export const repo = 'https://github.com/Incredible-Jian/CutPact'
export const publicOnly = import.meta.env.MODE === 'showcase' || offlineDemo
// Older reports only stored rounded duration. New reports include the proxy video track count.
export function lastProxyFrame(meta: Report['meta']) {
  const frames = Math.min(Math.ceil(meta.duration * 24), meta.proxy_frames ?? Math.round(meta.duration * 24))
  return Math.max(0, frames - 1)
}
let csrf = ''
export function session(user?: User | null) {
  csrf = user?.csrf || ''
}
export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}
export async function call<T>(
  path: string,
  data?: unknown,
  method = data === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
): Promise<T> {
  if (publicOnly) throw new ServiceError('交互样片不连接后端')
  const response = await fetch('/api' + path, {
    method,
    signal,
    credentials: 'same-origin',
    headers: {
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && csrf) window.dispatchEvent(new Event('session-expired'))
    throw new ServiceError(result.detail || '服务响应异常，请重试', response.status)
  }
  return result as T
}
export function sendVideo(
  pid: string,
  file: File,
  requestId: string,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<Version> {
  return new Promise((resolve, reject) => {
    if (publicOnly) {
      reject(new ServiceError('公开样片无法接收文件'))
      return
    }
    const req = new XMLHttpRequest()
    req.open('POST', '/api/projects/' + pid + '/versions')
    req.setRequestHeader('X-CSRF-Token', csrf)
    req.setRequestHeader('Idempotency-Key', requestId)
    req.responseType = 'json'
    req.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
    }
    req.onload = () =>
      req.status >= 200 && req.status < 300
        ? resolve(req.response)
        : reject(new ServiceError(req.response?.detail || '上传失败', req.status))
    req.onerror = () => reject(new ServiceError('网络中断。可重新提交同一文件。'))
    req.onabort = () => reject(new ServiceError('上传已停止，请在项目中检查提交状态。'))
    signal.addEventListener('abort', () => req.abort(), { once: true })
    const data = new FormData()
    data.append('file', file)
    req.send(data)
  })
}
export const minutes = (t: number, precise = true) => {
  const n = Math.max(0, Math.round(t * 100))
  return (
    String(Math.floor(n / 6000)).padStart(2, '0') +
    ':' +
    String(Math.floor(n / 100) % 60).padStart(2, '0') +
    (precise ? '.' + String(n % 100).padStart(2, '0') : '')
  )
}
export const bytes = (n: number) =>
  n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GiB' : (n / 1048576).toFixed(1) + ' MiB'
export const date = (t?: number) =>
  t
    ? new Date(1000 * t).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
export const status = {
  conflict: '有冲突',
  uncertain: '证据不足',
  manual: '人工核对',
  matched: '已匹配',
  clear: '未检出',
}
export const sources = { screen: '画面', speech: '口播', file: '文件' }
export const channelNames = { ...sources, both: '画面和口播', either: '画面或口播', human: '人工' }
export const roles = { owner: '管理员', editor: '剪辑师', reviewer: '审核人', viewer: '观察员' }
export const voteNames = { confirmed: '已确认', waived: '已豁免', fix: '需修改', reset: '已撤回' }
export const reviewNames = { open: '待复核', returned: '已退回', approved: '已批准' }
export const ongoing = (v: Version) => v.state === 'running' || v.state === 'queued'
export const risk = (f: Finding) => ['conflict', 'manual', 'uncertain'].includes(f.status)
export const order = (f: Finding) => ({ conflict: 0, uncertain: 1, manual: 2, matched: 3, clear: 4 })[f.status]
export const fileUrl = (v: Version, file: string) =>
  v.pid === 'showcase'
    ? demoAsset('./showcase/' + v.id + '/' + file)
    : '/api/versions/' + v.id + '/files/' + file
export const message = (e: unknown) =>
  e instanceof ServiceError ? e.message : '无法连接服务，请检查运行状态后重试。'
export function titleOf(f: Finding, r: Rule) {
  const w =
    r.window === 'first' ? '前 ' + r.seconds + ' 秒' : r.window === 'last' ? '最后 ' + r.seconds + ' 秒' : ''
  const c = channelNames[r.channel]
  const names = {
    price: (r.channel === 'both' ? '画面与口播' : c) + '价格' + (f.status === 'conflict' ? '不符' : '核对'),
    avoid: '避用词「' + r.target + '」',
    require: w + c + '出现「' + r.target + '」',
    ratio: '视频画幅 ' + r.target,
    duration: '视频时长 ≤ ' + r.target + ' 秒',
    black: '连续黑场 ≤ ' + r.target + ' 秒',
    silence: '连续静音 ≤ ' + r.target + ' 秒',
    manual: r.target,
  }
  return names[r.kind]
}
export function download(name: string, content: string, mime = 'application/json') {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
