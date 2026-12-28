import type { Brief, Cue, Frame } from './types'
import { precise } from './media'

export type Moment = { index: number; time: number; reason: string }
export type Slide = { time: number; edges: Uint8Array }
export type Rank = { time: number; index: number; flash: number; change: number }
const W = 16,
  H = 16
// Average two-directional local contrast per cell. The source pixel buffers are never retained.
export function sketch(image: ImageData): Uint8Array {
  const { width: w, height: h, data } = image
  const gray = new Uint8Array(w * h)
  for (let i = 0; i < gray.length; i++)
    gray[i] = (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8
  const sum = new Float32Array(W * H),
    count = new Uint16Array(W * H)
  for (let y = 1; y < h - 1; y++) {
    const row = Math.floor((y * H) / h) * W
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x,
        k = row + Math.floor((x * W) / w)
      const e = Math.abs(gray[i - 1] - gray[i + 1]) + Math.abs(gray[i - w] - gray[i + w])
      sum[k] += Math.min(255, Math.max(0, e - 20) * 1.6)
      count[k]++
    }
  }
  return Uint8Array.from(sum, (v, k) => Math.round(v / Math.max(1, count[k])))
}

export function rank(frames: Slide[]): Rank[] {
  const step = frames.length > 1 ? frames[1].time - frames[0].time : 1
  const scales = step < 0.09 ? [0, 0.075, 0.16, 0.32, 0.66, 1.2] : [0, 0.32, 0.66, 1.2]
  const intervals = [...new Set(scales.map((v, i) => (i ? Math.max(1, Math.round(v / step)) : 1)))]
  return frames.map(({ time, edges }, index) => {
    let flash = 0,
      change = 0
    for (const gap of intervals) {
      const before = frames[Math.max(0, index - gap)].edges,
        after = frames[Math.min(frames.length - 1, index + gap)].edges
      let local = 0,
        diff = 0,
        peak = 0
      for (let j = 0; j < edges.length; j++) {
        const a = edges[j] - before[j],
          b = edges[j] - after[j]
        // An overlay often raises local contrast and later returns to baseline. Subtract
        // the residual motion between neighbours so a plain scene cut ranks lower.
        const excess = Math.max(0, Math.min(a, b) - 0.55 * Math.abs(before[j] - after[j]) - 3)
        local += excess
        peak = Math.max(peak, excess)
        diff += Math.max(0, a - 3)
      }
      if (index - gap >= 0 && index + gap < frames.length)
        flash = Math.max(flash, (local + peak * 3) / (1 + 0.1 * gap))
      if (gap === 1) change = diff
    }
    return { index, time, flash, change }
  })
}

export function slots(duration: number, thorough: boolean) {
  const count = Math.max(1, Math.ceil(duration * (thorough ? 9 : 6)))
  const n = Math.min(thorough ? 405 : 210, count)
  return Array.from({ length: n }, (_, i) => precise(((i + 0.5) * duration) / n))
}

export function budget(seconds: number, _thorough: boolean) {
  // Both scouts share an OCR budget so that a denser scout need not double inference cost.
  return Math.min(30, Math.max(4, Math.ceil(3 + seconds * 0.87)))
}
const priceCue = /[元块￥¥]|到手|只要|售价|券后|价格/
const nearest = (t: number, all: { time: number }[]) =>
  all.reduce((v, p) => Math.min(v, Math.abs(p.time - t)), Infinity)
const ranked = (data: Rank[], key: 'change' | 'flash') =>
  [...data].sort((a, b) => b[key] - a[key] || a.time - b.time)
const byTime = (a: Moment, b: Moment) => a.time - b.time
function builder(data: Rank[], limit: number, chosen: Moment[] = []) {
  const add = (item: Rank | undefined, reason: string, apart = 0.001) => {
    if (!item || chosen.length >= limit || nearest(item.time, chosen) < apart) return false
    chosen.push({ index: item.index, time: item.time, reason })
    return true
  }
  const at = (time: number, reason: string, apart: number) => {
    const target = data.reduce(
      (best, r) => (Math.abs(r.time - time) < Math.abs(best.time - time) ? r : best),
      data[0],
    )
    return add(target, reason, apart)
  }
  const fill = () => {
    while (chosen.length < Math.min(data.length, limit)) {
      const score = (item: Rank) =>
        nearest(item.time, chosen) * (1 + Math.min(0.2, (item.flash + item.change) / 6500))
      const best = data.reduce((b, r) => (score(r) > score(b) ? r : b))
      if (!add(best, '时间轴补齐')) break
    }
  }
  return { add, at, fill, chosen }
}

export function plan(data: Rank[], cap: number, cues: Cue[]) {
  if (!data.length) return []
  const { add, at, fill, chosen } = builder(data, cap)
  add(data[0], '片头')
  add(data.at(-1), '片尾')
  const gap = data.at(-1)!.time / Math.max(1, cap)
  const apart = Math.max(0.11, gap * 0.42)
  let used = 0
  for (const row of ranked(data, 'flash')) {
    if (row.flash < 9 || used >= Math.max(1, Math.ceil(cap * 0.26))) break
    // The spacing budget grows with clip length. Do not let an opening or
    // closing anchor suppress a short overlay nearly a second away on a long cut.
    if (add(row, '短时贴片', Math.min(0.6, apart))) used++
  }
  used = 0
  for (const cue of cues) {
    if (used >= Math.max(1, Math.floor(cap * 0.2))) break
    if (priceCue.test(cue.text) && at((cue.start + cue.end) / 2, '金额出现时段', apart)) used++
  }
  used = 0
  for (const row of ranked(data, 'change')) {
    if (row.change < 35 || used >= Math.floor(cap * 0.18)) break
    if (add(row, '画面变化', Math.max(0.22, gap * 0.68))) used++
  }
  fill()
  return chosen.sort(byTime)
}

export function revisit(
  data: Rank[],
  cap: number,
  first: Moment[],
  frames: Frame[],
  cues: Cue[],
  spec: Brief,
  duration: number,
) {
  if (!data.length || first.length >= cap) return []
  const { add, at, fill, chosen } = builder(data, cap, [...first])
  const span = Math.min(3, duration)
  const sampleText = (f: Frame) =>
    f.lines
      .map((l) => l.text)
      .join('')
      .replace(/\s/g, '')
  const absent = (s: string, from: number, to: number) =>
    s
      .split(/[，,、；;\n]+/)
      .map((t) => t.trim().replace(/\s/g, ''))
      .some((t) => t && !frames.some((f) => f.time >= from && f.time <= to && sampleText(f).includes(t)))
  if (absent(spec.intro, 0, span)) at(span * 0.5, '复查片头要求', 0.2)
  if (absent(spec.outro, duration - span, duration)) at(duration - span * 0.5, '复查片尾要求', 0.2)
  for (const c of cues.filter((c) => priceCue.test(c.text)).slice(0, 5)) {
    const mid = (c.start + c.end) / 2
    if (!frames.some((f) => f.time >= c.start && f.time <= c.end && priceCue.test(sampleText(f)))) {
      at(mid, '补查口播对应画面', 0.16)
    } else {
      const t = [c.start + 0.1, c.end - 0.1].sort((a, b) => nearest(b, chosen) - nearest(a, chosen))[0]
      at(t, '复查金额上下文', 0.32)
    }
  }
  const low = frames.filter((f) => f.lines.some((l) => l.score < 0.82 && /[0-9元¥￥]|[最禁赔]/.test(l.text)))
  for (const f of low.slice(0, 2)) at(f.time + 0.22, '复查模糊文字', 0.15)
  for (const item of ranked(data, 'flash')) {
    if (item.flash < 8 || chosen.length >= cap - 1) break
    add(item, '复查短时贴片', Math.min(0.6, Math.max(0.25, (duration / cap) * 0.38)))
  }
  fill()
  return chosen.slice(first.length).sort(byTime)
}
