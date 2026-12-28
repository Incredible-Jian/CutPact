/** Optional manual save, separate from the intentionally shareable revision ticket.
 * Nothing here is an attestation. On restore, all machine observations are measured again.
 */
import { parseTicket, ticketJSON } from './ticket'
import type { Ticket } from './ticket'
import type { RecordSet } from './report'
import type { Check } from './verdict'
import type { Clip, Cue, Mark, Marks, Pin, Session } from './types'
import { openMedia, pixels, release, seek, timeOf } from './media'

type Sticky = Omit<Pin, 'thumb'>
type Entry = Mark & { id: string; evidence: string; at: number }
type Fingerprint = { bytes: number; sha256: string }
export type Work = {
  ticket: Ticket
  marks: Entry[]
  annotations: Sticky[]
  extra: number[]
  subtitles: string
  source: Fingerprint
}
const schema = 'cutpact.work/1'
const LIMIT = 262144
const utf8 = new TextEncoder()
const hashFormat = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
async function sha(input: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}
const contentHash = (input: unknown) => sha(utf8.encode(JSON.stringify(input)).buffer)
const captionHash = (cues: Cue[]) =>
  cues.length ? contentHash(cues.map((c) => [c.start, c.end, c.text])) : Promise.resolve('')
const checkHash = (c: Check) =>
  contentHash([
    c.id,
    c.state,
    c.title,
    c.detail,
    c.anchor,
    c.proof.map((p) => [p.kind, p.at, p.until, p.box, p.text, p.score]),
  ])
export async function workJSON(data: RecordSet, file: Blob) {
  const source = { bytes: file.size, sha256: await sha(await file.arrayBuffer()) }
  const annotations = (data.pins || []).map(({ id, at, text, point }) => ({ id, at, text, point }))
  const marks = await Promise.all(
    data.checks
      .filter((c) => data.marks[c.id])
      .map(async (c) => ({
        id: c.id,
        at: c.anchor,
        evidence: await checkHash(c),
        decision: data.marks[c.id].decision,
        note: data.marks[c.id].note,
      })),
  )
  const subtitles = await captionHash(data.session.cues.filter((c) => c.source === 'captions'))
  const extra = data.session.frames.filter((f) => f.reason === '手动补查').map((f) => f.time)
  return (
    JSON.stringify(
      { schema, source, ticket: JSON.parse(ticketJSON(data)), marks, annotations, extra, subtitles },
      null,
      2,
    ) + '\n'
  )
}
function item(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x)
}
const safe = (s: unknown, limit: number): s is string =>
  typeof s === 'string' &&
  s.length <= limit &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)
export async function readWork(file: Blob, clip: Pick<Clip, 'poster' | 'duration' | 'file'>): Promise<Work> {
  const bad = '草稿格式无效或记录不完整。请选择单独导出的 work.json 文件。'
  if (file.size > LIMIT) throw Error('草稿不能超过 256 KB。')
  let data: unknown
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
  } catch {
    throw Error(bad)
  }
  if (
    !item(data) ||
    data.schema !== schema ||
    !item(data.source) ||
    !item(data.ticket) ||
    !hashFormat(data.source.sha256) ||
    !Array.isArray(data.extra) ||
    data.extra.length > (clip.poster ? 0 : 8) ||
    !Array.isArray(data.annotations) ||
    data.annotations.length > 24 ||
    !Array.isArray(data.marks) ||
    data.marks.length > 33 ||
    typeof data.subtitles !== 'string' ||
    (data.subtitles !== '' && !hashFormat(data.subtitles))
  )
    throw Error(bad)
  const ticket = parseTicket(JSON.stringify(data.ticket), clip.poster)
  if (!!data.subtitles !== ticket.prior.hadCaptions) throw Error(bad)
  const timestamp = (t: unknown): t is number =>
    typeof t === 'number' &&
    Number.isFinite(t) &&
    t >= 0 &&
    t <= clip.duration + 0.001 &&
    (!clip.poster || t === 0)
  const extra: number[] = []
  for (const t of data.extra) {
    if (!timestamp(t) || extra.some((v) => Math.abs(t - v) < 0.001)) throw Error(bad)
    extra.push(t)
  }
  const marks: Entry[] = [],
    annotations: Sticky[] = []
  for (const m of data.marks) {
    if (
      !item(m) ||
      typeof m.id !== 'string' ||
      !ticket.prior.checks.some((c) => c.id === m.id) ||
      marks.some((p) => p.id === m.id) ||
      !['fix', 'pending', 'dismiss'].includes(String(m.decision)) ||
      typeof m.decision !== 'string' ||
      !safe(m.note, 500) ||
      !timestamp(m.at) ||
      !hashFormat(m.evidence)
    )
      throw Error(bad)
    marks.push({
      id: m.id,
      note: m.note,
      decision: m.decision as Mark['decision'],
      evidence: String(m.evidence),
      at: m.at,
    })
  }
  for (const p of data.annotations) {
    if (
      !item(p) ||
      typeof p.id !== 'number' ||
      !Number.isSafeInteger(p.id) ||
      p.id < 1 ||
      p.id > 1000000 ||
      annotations.some((v) => v.id === p.id) ||
      !timestamp(p.at) ||
      !safe(p.text, 240) ||
      !p.text.trim()
    )
      throw Error(bad)
    if (
      p.point !== undefined &&
      (!Array.isArray(p.point) ||
        p.point.length !== 2 ||
        !p.point.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1))
    )
      throw Error(bad)
    annotations.push({ id: p.id, at: p.at, text: p.text, point: p.point as Sticky['point'] })
  }
  if (data.source.bytes !== clip.file.size || (await sha(await clip.file.arrayBuffer())) !== data.source.sha256)
    throw Error('素材与草稿不匹配。请选原来的同一份文件。要对比改稿，请导入上版复查单。')
  return {
    ticket,
    marks,
    annotations,
    extra,
    subtitles: data.subtitles,
    source: { bytes: clip.file.size, sha256: String(data.source.sha256) },
  }
}
export async function restoreMarks(work: Work, session: Session, checks: Check[]) {
  const marks: Marks = {},
    missing: string[] = []
  const sameSubs = work.subtitles === (await captionHash(session.cues.filter((c) => c.source === 'captions')))
  const sameVoice = work.ticket.prior.hadVoice === session.cues.some((c) => c.source === 'voice')
  let reopened = 0
  for (const value of work.marks) {
    const check = checks.find((c) => c.id === value.id)
    if (!check) {
      missing.push('原记录未能对应 · ' + timeOf(value.at) + ' · ' + (value.note || '请重看片段'))
      continue
    }
    const same = sameSubs && sameVoice && value.evidence === (await checkHash(check))
    if (!same) reopened++
    marks[check.id] = { decision: same ? value.decision : 'pending', note: value.note }
  }
  const warnings = ['从同一素材的本机草稿继续。已重新识别，复核意见来自草稿，请核对来源。']
  if (reopened) warnings.push(reopened + ' 条依据或输入发生变化，已保留留言，请重新判断。')
  if (!sameSubs || !sameVoice) warnings.push('本次识别的口播可用性或字幕与原草稿不同。')
  return { marks, warnings: [...warnings, ...missing] }
}
export async function restorePins(clip: Clip, work: Work, signal: AbortSignal): Promise<Pin[]> {
  if (!work.annotations.length) return []
  const media = await openMedia(clip.url, clip.poster, signal)
  try {
    const image = pixels(clip, 620)
    const pins: Pin[] = []
    for (const pin of [...work.annotations].sort((a, b) => a.at - b.at)) {
      await seek(media, pin.at, signal)
      image.draw(media)
      pins.push({ ...pin, thumb: image.thumb() })
    }
    return pins
  } finally {
    release(media)
  }
}
