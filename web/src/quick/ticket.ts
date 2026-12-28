/** A deliberately small cross-day recheck record. No imported HTML, links, screenshots or OCR. */
import type { RecordSet } from './report'
import type { Brief } from './types'
import type { Check, Outcome } from './verdict'
import { compact, terms, validate } from './verdict'

type PriorCheck = Pick<Check, 'id' | 'title' | 'state'>
export type Prior = {
  checks: PriorCheck[]
  version: number
  hadCaptions: boolean
  hadVoice: boolean
  imported?: boolean
  manual?: string[]
}
export type Ticket = { spec: Brief; prior: Prior; poster: boolean }
const key = 'cutpact.recheck/1'
export function ticketJSON({ session, checks, version, marks }: RecordSet) {
  return (
    JSON.stringify(
      {
        schema: key,
        version,
        poster: session.poster,
        spec: session.spec,
        hadCaptions: session.cues.some((c) => c.source === 'captions'),
        hadVoice: session.cues.some((c) => c.source === 'voice'),
        rows: checks.map((c) => ({ id: c.id, state: c.state, fix: marks[c.id]?.decision === 'fix' })),
      },
      null,
      2,
    ) + '\n'
  )
}
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
const fields = ['price', 'intro', 'outro', 'forbidden', 'required'] as const
function safe(t: unknown, max = 248): t is string {
  return (
    typeof t === 'string' &&
    t.length <= max &&
    !/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/.test(t)
  )
}
function labels(brief: Brief, poster: boolean) {
  const map = new Map<string, string>()
  const words = [
    ['avoid', '避用词', brief.forbidden],
    ['require', '画面必需', brief.required],
    ['intro', '片头', poster ? '' : brief.intro],
    ['outro', '片尾', poster ? '' : brief.outro],
  ] as const
  for (const [role, label, text] of words)
    for (const word of terms(text)) map.set(role + '/' + compact(word), label + '“' + word + '”')
  if (brief.price.trim()) map.set('price', '约定价 ' + brief.price)
  return map
}
export function parseTicket(raw: string, poster: boolean): Ticket {
  const invalid = '无法载入复查单。请使用帧契导出的 recheck.json 文件，不能用完整检查数据代替。'
  if (raw.length > 65536) throw Error(invalid)
  let data: unknown
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    throw Error(invalid)
  }
  if (
    !object(data) ||
    data.schema !== key ||
    typeof data.poster !== 'boolean' ||
    !object(data.spec) ||
    !Number.isSafeInteger(data.version) ||
    Number(data.version) < 1 ||
    Number(data.version) > 999999 ||
    typeof data.hadCaptions !== 'boolean' ||
    typeof data.hadVoice !== 'boolean' ||
    !Array.isArray(data.rows) ||
    data.rows.length < 1 ||
    data.rows.length > 33
  )
    throw Error(invalid)
  if (data.poster !== poster) throw Error('复查单和素材类型不一致。视频需和视频对比，封面需和封面对比。')
  const spec = data.spec
  for (const k of fields) if (!safe(spec[k], k === 'price' ? 14 : 248)) throw Error(invalid)
  if (
    typeof spec.voice !== 'boolean' ||
    typeof spec.thorough !== 'boolean' ||
    (poster && (spec.voice || spec.intro || spec.outro || data.hadCaptions || data.hadVoice)) ||
    (!spec.voice && data.hadVoice)
  )
    throw Error(invalid)
  const brief: Brief = {
    price: spec.price as string,
    intro: spec.intro as string,
    outro: spec.outro as string,
    required: spec.required as string,
    forbidden: spec.forbidden as string,
    voice: spec.voice,
    thorough: spec.thorough,
  }
  if (validate(brief, poster)) throw Error(invalid)
  const title = labels(brief, poster)
  const allowed = new Map(title)
  if (!allowed.size) allowed.set('overview', '文字核对')
  if (!allowed.has('price')) allowed.set('price', '画面和口播金额')
  const seen = new Set<string>(),
    checks: PriorCheck[] = [],
    manual: string[] = []
  for (const row of data.rows) {
    if (
      !object(row) ||
      !safe(row.id, 180) ||
      seen.has(row.id) ||
      !allowed.has(row.id) ||
      typeof row.state !== 'string' ||
      !['attention', 'review', 'observed'].includes(row.state) ||
      typeof row.fix !== 'boolean'
    )
      throw Error(invalid)
    seen.add(row.id)
    checks.push({ id: row.id, title: allowed.get(row.id)!, state: row.state as Outcome })
    if (row.fix) manual.push(row.id)
  }
  if ([...title.keys()].some((k) => !seen.has(k)) || (seen.has('overview') && seen.size !== 1))
    throw Error(invalid)
  return {
    spec: brief,
    poster,
    prior: {
      version: Number(data.version),
      checks,
      hadCaptions: data.hadCaptions,
      hadVoice: data.hadVoice,
      imported: true,
      manual,
    },
  }
}
