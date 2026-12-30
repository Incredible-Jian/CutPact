import { amounts, conditionReason, printPrice, yuan } from './money'
import type { Amount } from './money'
import type { Box, Brief, Frame, Session, Marks, Mark } from './types'

export type Origin = 'screen' | 'voice' | 'captions'
export type Citation = {
  kind: Origin
  at: number
  until?: number
  box?: Box
  text: string
  score: number | null
}
export type Outcome = 'attention' | 'review' | 'observed'
export type Check = {
  id: string
  group: 'price' | 'avoid' | 'require' | 'intro' | 'outro' | 'overview'
  title: string
  detail: string
  tip: string
  state: Outcome
  proof: Citation[]
  anchor: number
}
export const sources: Record<Origin, string> = { screen: '画面', voice: '口播', captions: '字幕' }
export const bucket: Record<Outcome, string> = { attention: '发现差异', review: '需确认', observed: '已记录' }
export const decision: Record<Mark['decision'], string> = {
  fix: '请修改',
  dismiss: '无需改',
  pending: '待复核',
}
export const emptyMark: Mark = { decision: 'pending', note: '' }
export const emptyBrief: Brief = {
  price: '',
  intro: '',
  outro: '',
  required: '',
  forbidden: '全网最低，百分百有效',
  thorough: false,
  voice: true,
}
export const demoBrief: Brief = {
  ...emptyBrief,
  price: '39',
  intro: '青柚',
  outro: '立即选购',
  forbidden: '全网最低',
}
export const compact = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[\s\p{P}\u200B-\u200D\uFEFF]/gu, '')
    .toLowerCase()
export function terms(s: string) {
  const book = new Map<string, string>()
  for (const item of s.split(/[，,、;；\n]+/)) {
    const text = item.trim(),
      key = compact(text)
    if (key && !book.has(key)) book.set(key, text)
  }
  return [...book.values()]
}

export function validate(brief: Brief, poster: boolean) {
  if (brief.price.trim() && yuan(brief.price) === null)
    return '请用数字填写约定价格，最多 6 位整数和 2 位小数。'
  const sets = [brief.forbidden, brief.required, ...(poster ? [] : [brief.intro, brief.outro])].map(terms)
  if (sets.some((items) => items.length > 8 || items.some((t) => t.length > 30)))
    return '每个输入框最多 8 个词，每个词不超过 30 个字符。'
  for (const banned of sets[0])
    if (
      sets
        .slice(1)
        .flat()
        .some((t) => compact(t).includes(compact(banned)))
    )
      return '“' + banned + '”同时出现在避用词和必需文案里，请检查要求。'
  return ''
}

function onScreen(frame: Frame): Citation[] {
  return frame.lines.map((line) => ({
    kind: 'screen',
    at: frame.time,
    text: line.text,
    box: line.box,
    score: line.score,
  }))
}
export function evidence(r: Session): Citation[] {
  return [
    ...r.frames.flatMap(onScreen),
    ...r.cues.map((c) => ({ kind: c.source, at: c.start, until: c.end, text: c.text, score: c.score })),
  ]
}
type Hit = Amount & { cite: Citation }
const name = (o: Origin) => sources[o]
const num = (h: Hit) => name(h.cite.kind) + ' ' + printPrice(h.cents)
const distinct = <T>(items: T[]) => [...new Set(items)]
const clear = (c: Citation) => c.score == null || c.score >= (c.kind === 'screen' ? 0.85 : 0.72)
function prices(r: Session, refs: Citation[]): Check | null {
  const expected = yuan(r.spec.price)
  const qualifiers = refs.map((cite) => ({ cite, reason: conditionReason(cite.text) })).filter((c) => c.reason)
  const contextProof: Citation[] = []
  const hits: Hit[] = refs.flatMap((cite) =>
    amounts(cite.text).map((a) => {
      const nearby = qualifiers.find(
        ({ cite: q }) =>
          q.kind === cite.kind &&
          (cite.kind === 'screen'
            ? Math.abs(q.at - cite.at) < 0.035
            : q.at <= (cite.until ?? cite.at) + 0.3 && (q.until ?? q.at) >= cite.at - 0.3),
      )
      if (nearby && nearby.cite !== cite && !a.context) contextProof.push(nearby.cite)
      return { ...a, cite, context: a.context || (nearby ? '结合邻近文字，' + nearby.reason : '') }
    }),
  )
  const source = (kind: Origin) => hits.filter((h) => h.cite.kind === kind)
  const screens = source('screen'),
    voices = source('voice'),
    subtitles = source('captions')
  const samples: Hit[] = []
  for (const hit of hits) {
    const seen = samples.findIndex((s) => s.cents === hit.cents && s.cite.kind === hit.cite.kind)
    if (seen < 0) samples.push(hit)
    else if (!clear(samples[seen].cite) && clear(hit.cite)) samples[seen] = hit
  }
  const amountsFound = distinct(hits.map((h) => h.cents))
  const inOneSource = [screens, voices, subtitles].some((part) => distinct(part.map((h) => h.cents)).length > 1)
  const second = voices[0] || subtitles[0]
  const aligned = screens.find(
    (s) =>
      second && s.cite.at >= second.cite.at - 0.6 && s.cite.at <= (second.cite.until || second.cite.at) + 0.6,
  )
  const timed = !!aligned
  const proof = distinct([
    ...(aligned ? [aligned.cite] : []),
    ...samples.map((h) => h.cite),
    ...contextProof,
    ...hits.map((h) => h.cite),
  ])
  const check = (state: Outcome, title: string, detail: string, tip: string): Check => ({
    id: 'price',
    group: 'price',
    title,
    state,
    detail,
    tip,
    anchor: proof[0]?.at || 0,
    proof,
  })
  const hint = expected !== null ? '约定价为 ' + printPrice(expected) + '。' : '未填写约定价。'
  if (!hits.length) {
    if (expected === null) return null
    return check(
      'review',
      '没有读到明确的金额',
      hint + '未识别到带货币单位或明确价格提示的数字。',
      '检查是否只写了裸数字、艺术字或很小的角标，并回听原声。',
    )
  }
  const screen = screens[0]
  const summary = samples.slice(0, 3).map(num).join('，') + (samples.length > 3 ? ' 等' : '')
  const ctx = hits.find((h) => h.context)?.context
  const weak = samples.some((h) => !clear(h.cite))
  if (ctx || inOneSource || weak) {
    const reason = ctx || (inOneSource ? '同一渠道有多个金额，可能对应不同商品或价格条件' : '识别文字不够清晰')
    return check(
      'review',
      '金额需要结合上下文确认',
      summary + '。' + hint + reason + '。',
      '核对规格、定金、原价划线和满减条件，听清否定词和小数。',
    )
  }
  if (expected !== null && samples.some((h) => h.cents !== expected)) {
    const direct = screen && screen.cents !== expected
    return check(
      direct ? 'attention' : 'review',
      samples.length > 1 && amountsFound.length > 1 ? summary : summary + '，约定 ' + printPrice(expected),
      hint + (direct ? '抽查画面读到不同的金额。' : '口播或字幕与约定值有差异，可能存在转写误差。'),
      '先核实商品规格和价格条件，再统一画面、口播及导入字幕的金额。',
    )
  }
  if (amountsFound.length > 1)
    return check(
      'review',
      summary,
      timed
        ? '在相近时段发现不同的金额，可能存在口播或字幕错位。'
        : '金额来自不同渠道或时段，无法确认是否属于相同商品。',
      '对照原声、画面和商品规格。若指同一价格，请统一表述。',
    )
  if (expected !== null && !screen)
    return check(
      'review',
      '画面未读到约定价',
      hint + summary + '。',
      '检查原片中的价格标注是否清楚，必要时补查其他画面。',
    )
  const detail =
    (expected !== null ? hint : '') +
    (samples.length > 1 ? '抽查片段中读到相同的金额。' : '只有一个渠道读到了金额，无法核对其他渠道。')
  return check('observed', summary, detail, '核实这是正确的规格与优惠条件。语音转写可能把同音字或小数听错。')
}

export function checkSession(r: Session): Check[] {
  const refs = evidence(r)
  const checks: Check[] = []
  const price = prices(r, refs)
  if (price) checks.push(price)
  const list = refs.map((c) => ({ c, key: compact(c.text) }))
  const sets = [
    ['avoid', r.spec.forbidden, '避用词', 0, r.duration],
    ['require', r.spec.required, '画面', 0, r.duration],
    ['intro', r.poster ? '' : r.spec.intro, '片头 3 秒', 0, Math.min(3, r.duration)],
    ['outro', r.poster ? '' : r.spec.outro, '片尾 3 秒', Math.max(0, r.duration - 3), r.duration],
  ] as const
  for (const [group, words, label, from, to] of sets) {
    for (const word of terms(words)) {
      const needle = compact(word),
        avoid = group === 'avoid'
      const candidates = list.filter(({ c }) => (avoid || c.kind === 'screen') && c.at >= from && c.at <= to)
      const proof = candidates
        .filter(({ key }) => key.includes(needle))
        .map((x) => x.c)
        .sort((a, b) => a.at - b.at)
      const has = proof.length > 0,
        good = proof.some(clear)
      const available = candidates.length > 0
      const id = group + '/' + needle
      if (avoid) {
        const visual = proof.some((c) => c.kind === 'screen' && clear(c))
        checks.push({
          id,
          group,
          proof,
          anchor: proof[0]?.at || 0,
          state: has ? (visual ? 'attention' : 'review') : available ? 'observed' : 'review',
          title: has ? '发现“' + word + '”' : available ? '抽查未读到“' + word + '”' : '无法核查“' + word + '”',
          detail: has
            ? '你要求避开这个词。' + distinct(proof.map((c) => name(c.kind))).join('、') + '有匹配内容。'
            : '本次仅做文字匹配，可能漏掉短暂、模糊或变形的表达。',
          tip: has ? '核对语境，确认后删除或换成可验证的说法。' : '按需补查贴片、字幕及原声。',
        })
      } else {
        checks.push({
          id,
          group,
          proof,
          anchor: proof[0]?.at ?? (from + to) / 2,
          state: has && good ? 'observed' : 'review',
          title: label + (has ? '读到' : '未读到') + '“' + word + '”',
          detail: has
            ? good
              ? '抽查画面中有匹配文字。'
              : '匹配文字不够清晰，需要回看。'
            : '要求出现在' +
              label +
              '。' +
              (available ? '当前抽帧没有读到完整词组，不等于原片缺失。' : '该范围未读到可核对的画面文字。'),
          tip: has
            ? '核实展示位置、停留时间与可读性。'
            : '在指定时段定位画面并补查。若确实缺失，请补上这段文案。',
        })
      }
    }
  }
  if (!checks.length)
    checks.push({
      id: 'overview',
      group: 'overview',
      anchor: 0,
      title: '核对提取的文字',
      state: 'review',
      proof: refs.slice(0, 6),
      detail: '没有提取到明确金额，也未填写其他要求。',
      tip: '可补充约定价格、必需文案或避用词，再核对结果。',
    })
  return checks.sort(
    (a, b) =>
      ['attention', 'review', 'observed'].indexOf(a.state) -
      ['attention', 'review', 'observed'].indexOf(b.state),
  )
}
export function difference(previous: Pick<Check, 'id' | 'state'>[], next: Check[]) {
  const old = new Map(previous.map((item) => [item.id, item]))
  const fresh: Check[] = [],
    cleared: Check[] = [],
    remaining: Check[] = []
  for (const row of next) {
    const before = old.get(row.id)
    if (!before) {
      if (row.state !== 'observed') fresh.push(row)
      continue
    }
    if (before.state === 'observed' && row.state !== 'observed') fresh.push(row)
    if (before.state !== 'observed' && row.state === 'observed') cleared.push(row)
    if (before.state !== 'observed' && row.state !== 'observed') remaining.push(row)
  }
  return { fresh, cleared, remaining }
}
// Preserve a human note only if both the requirement and its observed evidence are unchanged.
export function retainMarks(marks: Marks, previous: Check[], next: Check[]): Marks {
  const retained: Marks = {}
  for (const row of next) {
    const before = previous.find((c) => c.id === row.id)
    if (marks[row.id] && JSON.stringify(before) === JSON.stringify(row)) retained[row.id] = marks[row.id]
  }
  return retained
}
