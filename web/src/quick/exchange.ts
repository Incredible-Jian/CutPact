/** A request is a deliberately small snapshot, not a decision, work draft or media file.
 * A new random issue number per export prevents accidentally pooling independent requests.
 * Anyone holding the data can edit it. The checksum does not authenticate people.
 */
import { timeOf } from './media'
import { todo, timelineSRT } from './report'
import type { RecordSet } from './report'
import { bucket } from './verdict'

export type Subject = {
  at: number
  heading: string
  context: string
  guidance: string
  image: string
  point: [number, number] | null
}
export type Offer = { item: Subject; initial: boolean; manual: boolean }
export type RequestSheet = {
  schema: 'cutpact.request/1'
  issue: string
  media: string
  version: number
  duration: number
  poster: boolean
  items: Subject[]
  ref: string
}
export type Answer = { item: number; choice: 'change' | 'keep' | 'talk'; text: string }
export type Reply = { schema: 'cutpact.reply/1'; ref: string; by: string; answers: Answer[] }
export const choices = { change: '请修改', keep: '保留现状', talk: '需要讨论' } as const
export const outcomes = { change: '建议修改', keep: '建议保留', talk: '需讨论', missing: '待补充' } as const
export const limits = { request: 6 * 1024 * 1024, reply: 128 * 1024, items: 60, people: 12, text: 240, by: 20 }
const requestSchema = 'cutpact.request/1' as const
const replySchema = 'cutpact.reply/1' as const
const encoder = new TextEncoder()
const clean = (v: string) =>
  v
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const invalid = '核对单格式不正确或内容已改变。请使用发起人导出的原始核对单。'
const badReply = '回复格式不正确。请使用从核对单下载的回复 JSON。'
const ensure = (ok: unknown, msg = invalid) => {
  if (!ok) throw Error(msg)
}
const fields = (x: unknown, keys: string[], msg = invalid) => {
  ensure(
    x &&
      typeof x === 'object' &&
      !Array.isArray(x) &&
      Object.keys(x).length === keys.length &&
      keys.every((k) => Object.hasOwn(x as object, k)),
    msg,
  )
}
const text = (s: unknown, n: number, required = false) =>
  typeof s === 'string' && s.length <= n && (!required || !!s.length) && clean(s) === s
const serial = (input: string) => encoder.encode(input).length
const bytesHex = (a: Uint8Array) => Array.from(a, (v) => v.toString(16).padStart(2, '0')).join('')
const hash = async (data: unknown) =>
  bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(data)))))
const place = (v: number, duration: number) => Number.isFinite(v) && v >= 0 && v <= duration
function clampTime(at: number, duration: number) {
  return Math.max(0, Math.min(duration, Math.round(at * 1000) / 1000))
}
export function offerItems(data: RecordSet): Offer[] {
  const defaults = new Set(todo(data).map((c) => c.id))
  const offers: Offer[] = data.checks.map((c) => {
    const proof = c.proof.find((p) => p.kind === 'screen')
    const frame = proof ? data.session.frames.find((f) => Math.abs(f.time - proof.at) < 0.0005) : undefined
    const at = data.session.poster ? 0 : clampTime(frame?.time ?? c.anchor, data.session.duration)
    return {
      initial: defaults.has(c.id),
      manual: false,
      item: {
        at,
        heading: clean(c.title).slice(0, 170).trim(),
        context: clean(bucket[c.state] + ' · ' + c.detail)
          .slice(0, 360)
          .trim(),
        guidance: clean(data.marks[c.id]?.note || '')
          .slice(0, 300)
          .trim(),
        image: frame?.thumb || '',
        point: null,
      },
    }
  })
  for (const pin of data.pins || [])
    offers.push({
      initial: false,
      manual: true,
      item: {
        at: data.session.poster ? 0 : clampTime(pin.at, data.session.duration),
        heading: '人工批注',
        context: clean(pin.text),
        guidance: '',
        image: pin.thumb,
        point: pin.point || null,
      },
    })
  return offers.sort((a, b) => a.item.at - b.item.at)
}
export function pickSubjects(offers: Offer[], chosen: number[], pictures: boolean, notes: boolean): Subject[] {
  return offers
    .filter((_, i) => chosen.includes(i))
    .map(({ item }) => ({
      at: item.at,
      heading: item.heading,
      context: item.context,
      guidance: notes ? item.guidance : '',
      image: pictures ? item.image : '',
      point: item.point,
    }))
}
function verifyPhoto(data: unknown) {
  if (data === '') return
  const prefix = 'data:image/jpeg;base64,'
  if (typeof data !== 'string' || data.length > 700000 || !data.startsWith(prefix)) throw Error(invalid)
  let raw = ''
  try {
    raw = atob(data.slice(prefix.length))
  } catch {
    throw Error(invalid)
  }
  // Only bounded canvas JPEGs. Never display a supplied URL or an SVG.
  ensure(btoa(raw) === data.slice(prefix.length) && raw.startsWith('\xff\xd8') && raw.endsWith('\xff\xd9'))
  const num = (i: number) => raw.charCodeAt(i) * 256 + raw.charCodeAt(i + 1)
  let i = 2
  while (i + 9 < raw.length && raw.charCodeAt(i) === 255) {
    const tag = raw.charCodeAt(i + 1),
      len = num(i + 2)
    ensure(len >= 2 && i + 2 + len <= raw.length)
    if (tag === 192 || tag === 194) {
      const w = num(i + 7),
        h = num(i + 5)
      ensure(len >= 8 && w > 0 && h > 0 && Math.max(w, h) <= 620)
      return
    }
    ensure([224, 225, 226, 238, 219, 196, 221, 254].includes(tag))
    i += 2 + len
  }
  throw Error(invalid)
}
function normalize(x: Omit<RequestSheet, 'ref'>): Omit<RequestSheet, 'ref'> {
  ensure(x.schema === requestSchema && typeof x.issue === 'string' && /^[\da-f]{32}$/.test(x.issue))
  ensure(
    Number.isSafeInteger(x.version) && x.version > 0 && x.version <= 1000000 && typeof x.poster === 'boolean',
  )
  ensure(Number.isFinite(x.duration) && (x.poster ? x.duration === 0 : x.duration > 0 && x.duration <= 90.05))
  ensure(typeof x.media === 'string' && (x.media === '' || /^[0-9a-f]{64}$/.test(x.media)))
  ensure(Array.isArray(x.items) && x.items.length >= 1 && x.items.length <= limits.items)
  const items = x.items.map((item) => {
    fields(item, ['at', 'heading', 'context', 'guidance', 'image', 'point'])
    const { at, heading, context, guidance, image, point } = item
    ensure(place(at, x.duration) && text(heading, 170, true) && text(context, 360, true) && text(guidance, 300))
    ensure(point === null || (Array.isArray(point) && point.length === 2 && point.every((n) => place(n, 1))))
    verifyPhoto(image)
    return { at, heading, context, guidance, image, point }
  })
  return {
    schema: requestSchema,
    issue: x.issue,
    media: x.media,
    version: x.version,
    duration: x.duration,
    poster: x.poster,
    items,
  }
}
// A scoped equality check. Only the local file holder can replay media in the UI.
// Do not include raw bytes, a stable media digest or the original path in the request.
async function scopedMedia(issue: string, file: Blob) {
  ensure(file.size > 0 && file.size <= 200000000, '请选不超过 200 MB 的原始短片或封面。')
  const digest = bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
  return hash(['cutpact.media/1', issue, digest])
}
export async function matchOriginal(sheet: RequestSheet, file: Blob) {
  ensure(!!sheet.media, '发起人没有附带原片校验值。')
  if (sheet.poster) ensure(file.size <= 20000000, '请选不超过 20 MB 的原始封面。')
  ensure(
    (await scopedMedia(sheet.issue, file)) === sheet.media,
    '这份文件与送审原件不同，未打开。请确认版本，转码或重新导出也会改变文件。',
  )
}
export async function makeSheet(
  version: number,
  duration: number,
  poster: boolean,
  items: Subject[],
  file?: Blob,
): Promise<RequestSheet> {
  ensure(items.length, '至少选择一项再生成核对单。')
  const issue = bytesHex(crypto.getRandomValues(new Uint8Array(16)))
  const meta = normalize({
    schema: requestSchema,
    issue,
    media: file ? await scopedMedia(issue, file) : '',
    version,
    duration: poster ? 0 : duration,
    poster,
    items,
  })
  const sheet = { ...meta, ref: await hash(meta) }
  ensure(serial(JSON.stringify(sheet)) <= limits.request, '核对单超过 6 MiB。请减少选中条目，或去掉缩略图。')
  return sheet
}
function parse(raw: string, limit: number, msg: string) {
  ensure(raw.length <= limit && serial(raw) <= limit, msg)
  try {
    return JSON.parse(raw)
  } catch {
    throw Error(msg)
  }
}
export async function parseSheet(raw: string): Promise<RequestSheet> {
  const x = parse(raw, limits.request, invalid)
  if (x?.schema === replySchema) throw Error('这是回复文件。请先打开原始核对单，再选择「汇总回复」。')
  fields(x, ['schema', 'issue', 'media', 'version', 'duration', 'poster', 'items', 'ref'])
  const meta = normalize(x)
  ensure(typeof x.ref === 'string' && x.ref === (await hash(meta)))
  return { ...meta, ref: x.ref }
}
export async function readExchange(file: Blob, kind: 'request' | 'reply') {
  ensure(
    file.size > 0 && file.size <= limits[kind],
    kind === 'request' ? '请选择 6 MiB 以内的核对单 JSON。' : '请选择 128 KiB 以内的回复 JSON。',
  )
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw Error('文件无法读取。请重新选择原始 JSON 文件。')
  }
}
export function makeReply(sheet: RequestSheet, by: string, answers: Answer[]): Reply {
  const name = clean(by)
  ensure(text(name, limits.by, true), '请填一个不超过 20 个字符的代号，方便对方区分意见。')
  return parseReply(
    sheet,
    JSON.stringify({
      schema: replySchema,
      ref: sheet.ref,
      by: name,
      answers: answers.map((a) => ({ ...a, text: clean(a.text) })),
    }),
  )
}
export function parseReply(sheet: RequestSheet, raw: string): Reply {
  const x = parse(raw, limits.reply, badReply)
  if (x?.schema === requestSchema) throw Error('这是核对单，请改选对方下载的回复文件。')
  fields(x, ['schema', 'ref', 'by', 'answers'], badReply)
  ensure(x.schema === replySchema && text(x.by, limits.by, true), badReply)
  ensure(
    x.ref === sheet.ref,
    '回复与当前核对单不匹配。同一版重新导出也会生成新单号，请打开对方收到的那份原件。',
  )
  ensure(Array.isArray(x.answers) && x.answers.length > 0 && x.answers.length <= sheet.items.length, badReply)
  const seen = new Set<number>()
  const answers = x.answers.map((a: Answer) => {
    fields(a, ['item', 'choice', 'text'], badReply)
    ensure(
      Number.isInteger(a.item) && a.item >= 0 && a.item < sheet.items.length && !seen.has(a.item),
      badReply,
    )
    ensure(
      typeof a.choice === 'string' && Object.hasOwn(choices, a.choice) && text(a.text, limits.text),
      badReply,
    )
    seen.add(a.item)
    return { item: a.item, choice: a.choice, text: a.text }
  })
  return { schema: replySchema, ref: x.ref, by: x.by, answers }
}
export const reviewerKey = (by: string) => clean(by.normalize('NFKC')).toLowerCase()
export function addReply(sheet: RequestSheet, existing: Reply[], incoming: Reply): Reply[] {
  ensure(incoming.ref === sheet.ref, badReply)
  ensure(
    !existing.some((r) => reviewerKey(r.by) === reviewerKey(incoming.by)),
    '这位复核人的代号已存在。若要替换，先移除旧回复，再打开新版。',
  )
  ensure(existing.length < limits.people, '一份核对单最多汇总 12 人的回复。')
  return [...existing, incoming]
}
export function summarizeReplies(sheet: RequestSheet, replies: Reply[]) {
  ensure(
    replies.every((r) => r.ref === sheet.ref),
    badReply,
  )
  return sheet.items.map((subject, i) => {
    const notes = replies.map((r) => ({ by: r.by, answer: r.answers.find((a) => a.item === i) }))
    const decisions = new Set(notes.flatMap((n) => (n.answer ? [n.answer.choice] : [])))
    const partial = notes.some((n) => !n.answer)
    const state: keyof typeof outcomes =
      decisions.size > 1 || decisions.has('talk')
        ? 'talk'
        : !decisions.size || partial
          ? 'missing'
          : decisions.has('change')
            ? 'change'
            : 'keep'
    return { subject, notes, state, index: i }
  })
}
export function sheetCode(s: RequestSheet) {
  return s.ref.slice(0, 8).toUpperCase()
}
export const location = (s: RequestSheet, i: Subject) => (s.poster ? '封面' : timeOf(i.at))
export const position = (i: Subject) =>
  i.point ? '画面左起 ' + Math.round(i.point[0] * 100) + '%，上起 ' + Math.round(i.point[1] * 100) + '%' : ''
export function summaryText(s: RequestSheet, rs: Reply[]) {
  return [
    '帧契 · 第 ' + s.version + ' 版 · 核对单 ' + sheetCode(s),
    '只统计已导入的 ' + rs.length + ' 份回复，未收到的意见不视为同意。代号未经身份核验，不能作为批准记录。',
    ...summarizeReplies(s, rs).map(({ subject, notes, state, index }) =>
      [
        index + 1 + '. ' + location(s, subject) + ' · ' + outcomes[state] + ' · ' + subject.heading,
        subject.context,
        position(subject),
        subject.guidance ? '发起方留言 · ' + subject.guidance : '',
        ...notes.map(
          ({ by, answer }) =>
            by +
            ' · ' +
            (answer ? choices[answer.choice] + (answer.text ? ' · ' + answer.text : '') : '未回复'),
        ),
      ]
        .filter(Boolean)
        .join('\n'),
    ),
  ].join('\n\n')
}
export function replySRT(s: RequestSheet, rs: Reply[]) {
  if (s.poster || !rs.length) return ''
  const events = summarizeReplies(s, rs)
    .filter((r) => r.state !== 'keep')
    .map(({ subject, notes, state, index }) => {
      const labels = notes.map(
        ({ by, answer }) =>
          by + ' ' + (answer ? choices[answer.choice] + (answer.text ? ' ' + answer.text : '') : '未回复'),
      )
      const context = subject.heading === '人工批注' ? ' ' + subject.context + ' ' + position(subject) : ''
      return {
        at: subject.at,
        row:
          '【' +
          outcomes[state] +
          ' #' +
          (index + 1) +
          '】' +
          subject.heading +
          context +
          ' · ' +
          labels.join(' / '),
      }
    })
  return timelineSRT(s.duration, events)
}
