/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import { transcribe } from './speech'
import { VISION, SPEECH, CACHE } from './weights'
import type { Box, Embedded, EngineJob, EngineResult, Line, Reading } from './types'

const scope = self as unknown as DedicatedWorkerGlobalScope
const send = (r: EngineResult) => scope.postMessage(r)
let detector: ort.InferenceSession
let reader: ort.InferenceSession
let alphabet: string[] = []
let engineRoot = ''
const speechFailure = '口播识别未完成。可以关闭口播检查重试，或改用字幕。'
const MAX_LINES = 22
const rounding = (x: number) => Math.round(x * 10000) / 10000
const failLoad = '无法加载本机识别引擎。请确认网络连接，再点重试。视频无需重新选择。'
type Asset = (typeof VISION | typeof SPEECH)[number]
async function download(root: string, inputs: readonly Asset[], embedded?: Embedded) {
  const total = inputs.reduce((s, item) => s + item[1], 0)
  if (import.meta.env.MODE === 'portable') {
    const files = []
    let received = 0
    for (const [file, size, expected] of inputs) {
      const raw = embedded?.[file]
      if (!raw || raw.byteLength !== size) throw Error('便携版内置模型不完整，请重新解压。')
      const digest = await crypto.subtle.digest('SHA-256', raw)
      if (Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('') !== expected)
        throw Error('便携版模型校验失败，请核对文件来源。')
      received += size
      send({ type: 'progress', loaded: received, total })
      files.push(new Uint8Array(raw))
    }
    return files
  }
  const base = new URL(root)
  if (base.origin !== scope.location.origin || !base.pathname.endsWith('/engine/'))
    throw Error('Unexpected engine path')
  let loaded = 0
  let cache: Cache | undefined
  try {
    cache = await scope.caches?.open(CACHE)
  } catch {
    // Storage may be disabled even when the Worker is allowed to fetch and verify weights.
  }
  async function get([file, bytes, expected]: Asset) {
    const url = new URL(file, base)
    const cached = await cache?.match(url).catch(() => undefined)
    const response =
      cached ||
      (await fetch(url, {
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(150000),
      }))
    if (!response.ok || !response.body) {
      if (cached) await cache?.delete(url).catch(() => false)
      throw Error(failLoad)
    }
    const stream = response.body.getReader(),
      data = new Uint8Array(bytes)
    let offset = 0
    while (true) {
      const { value, done } = await stream.read()
      if (done) break
      if (offset + value.length > bytes) {
        await stream.cancel()
        if (cached) await cache?.delete(url).catch(() => false)
        throw Error('模型文件超出预期长度，已停止加载。请重试。')
      }
      data.set(value, offset)
      offset += value.length
      loaded += value.length
      send({ type: 'progress', loaded, total })
    }
    const checksum = await crypto.subtle.digest('SHA-256', data)
    const sha = Array.from(new Uint8Array(checksum), (v) => v.toString(16).padStart(2, '0')).join('')
    if (offset !== bytes || sha !== expected) {
      await cache?.delete(url).catch(() => false)
      throw Error('模型文件不完整或校验失败。请重新加载引擎。')
    }
    if (!cached) await cache?.put(url, new Response(data)).catch(() => undefined)
    return data
  }
  const results = []
  for (const asset of inputs) results.push(await get(asset))
  return results
}
async function hear(pcm: Float32Array, embedded?: Embedded) {
  const [weights, symbols] = await download(engineRoot, SPEECH, embedded)
  const model = await ort.InferenceSession.create(weights, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
  try {
    return await transcribe(model, new TextDecoder().decode(symbols), pcm, (value) =>
      send({ type: 'hearing', value }),
    )
  } finally {
    await model.release()
  }
}
async function init(root: string, embedded?: Embedded) {
  engineRoot = root
  const [wasm, det, rec, chars] = await download(root, VISION, embedded)
  alphabet = ['', ...new TextDecoder().decode(chars).split('\n'), ' ']
  if (alphabet.length !== 6625) throw Error('无法校验识别字表。')
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmBinary = wasm
  ort.env.logLevel = 'error'
  const opts: ort.InferenceSession.SessionOptions = {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    enableCpuMemArena: true,
  }
  detector = await ort.InferenceSession.create(det, opts)
  reader = await ort.InferenceSession.create(rec, opts)
}
function surface(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  return ctx
}
// The converted PP-OCRv4 models expect BGR, channel first, scaled to [-1, 1].
function planes(
  ctx: OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  out: Float32Array,
  offset = 0,
  stride = w,
) {
  const px = ctx.getImageData(0, 0, w, h).data
  const size = stride * h
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4,
        k = offset + y * stride + x
      out[k] = px[i + 2] / 127.5 - 1
      out[k + size] = px[i + 1] / 127.5 - 1
      out[k + size * 2] = px[i] / 127.5 - 1
    }
  }
}

// Join diagonal neighbors on the probability map. Expand the shrunken core of a horizontal
// word by its area/perimeter ratio. Vertical and steeply rotated text need manual review.
function regions(scores: Float32Array, w: number, h: number) {
  const mask = new Uint8Array(w * h),
    queue = new Int32Array(w * h)
  for (let i = 0; i < mask.length; i++) if (scores[i] >= 0.3) mask[i] = 1
  const boxes: { rect: Box; area: number }[] = []
  for (let index = 0; index < mask.length; index++) {
    if (!mask[index]) continue
    let head = 0,
      tail = 1,
      left = w,
      top = h,
      right = 0,
      bottom = 0,
      sum = 0
    queue[0] = index
    mask[index] = 0
    while (head < tail) {
      const n = queue[head++],
        x = n % w,
        y = Math.floor(n / w)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      sum += scores[n]
      for (let yy = Math.max(0, y - 1); yy <= Math.min(y + 1, h - 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const m = yy * w + xx
          if (mask[m]) {
            mask[m] = 0
            queue[tail++] = m
          }
        }
      }
    }
    const rw = right - left + 1,
      rh = bottom - top + 1
    if (tail < 15 || rw < 4 || rh < 3 || rh > rw * 2.2 || sum / tail < 0.51 || tail / (rw * rh) < 0.18) continue
    const pad = (1.6 * rw * rh) / (2 * (rw + rh))
    const rect: Box = [
      Math.max(0, (left - pad) / w),
      Math.max(0, (top - pad) / h),
      Math.min(1, (right + 1 + pad) / w),
      Math.min(1, (bottom + 1 + pad) / h),
    ]
    boxes.push({ rect, area: rw * rh })
  }
  boxes.sort((a, b) => b.area - a.area)
  return { limited: boxes.length > MAX_LINES, boxes: boxes.slice(0, MAX_LINES).map((b) => b.rect) }
}

async function detect(source: OffscreenCanvas) {
  const scale = Math.min(1, 736 / Math.max(source.width, source.height))
  const side = (n: number) => Math.max(32, Math.round((scale * n) / 32) * 32)
  const w = side(source.width),
    h = side(source.height)
  const ctx = surface(w, h)
  ctx.drawImage(source, 0, 0, w, h)
  const buffer = new Float32Array(3 * w * h)
  planes(ctx, w, h, buffer)
  const input = new ort.Tensor('float32', buffer, [1, 3, h, w])
  const out = (await detector.run({ [detector.inputNames[0]]: input }))[detector.outputNames[0]]
  const result = regions(out.data as Float32Array, out.dims[3], out.dims[2])
  out.dispose()
  input.dispose()
  return result
}
function ctc(data: Float32Array, start: number, steps: number, classes: number) {
  if (classes !== alphabet.length) throw Error('字表与识别模型不匹配。')
  let prev = -1,
    score = 0,
    count = 0,
    text = ''
  for (let t = 0; t < steps; t++) {
    let best = 0
    const offset = start + t * classes
    for (let c = 1; c < classes; c++) if (data[offset + c] > data[offset + best]) best = c
    if (best !== prev && best > 0) {
      text += alphabet[best]
      score += data[offset + best]
      count++
    }
    prev = best
  }
  return { text: text.trim().slice(0, 250), score: rounding(score / Math.max(1, count)) }
}

async function run(pixels: ImageData): Promise<Reading> {
  const start = performance.now(),
    source = surface(pixels.width, pixels.height)
  source.putImageData(pixels, 0, 0)
  const { boxes, limited } = await detect(source.canvas)
  const lines: Line[] = []
  const crops = boxes
    .map((box) => {
      const [a, b, c, d] = box,
        x = a * pixels.width,
        y = b * pixels.height,
        w = (c - a) * pixels.width,
        h = (d - b) * pixels.height
      return { x, y, w, h, box, width: Math.max(8, Math.min(768, Math.ceil((48 * w) / h))) }
    })
    .sort((a, b) => a.width - b.width)
  for (let i = 0; i < crops.length; i += 4) {
    const batch = crops.slice(i, i + 4)
    const width = Math.max(160, Math.ceil(batch[batch.length - 1].width / 32) * 32)
    const block = 3 * width * 48
    const buffer = new Float32Array(block * batch.length)
    const ctx = surface(width, 48)
    batch.forEach((c, j) => {
      ctx.drawImage(source.canvas, c.x, c.y, c.w, c.h, 0, 0, c.width, 48)
      planes(ctx, c.width, 48, buffer, j * block, width)
    })
    const input = new ort.Tensor('float32', buffer, [batch.length, 3, 48, width])
    const output = (await reader.run({ [reader.inputNames[0]]: input }))[reader.outputNames[0]]
    const [, steps, classes] = output.dims
    for (let j = 0; j < batch.length; j++) {
      const rec = ctc(output.data as Float32Array, j * steps * classes, steps, classes)
      if (rec.text && rec.score >= 0.42) lines.push({ ...rec, box: batch[j].box.map(rounding) as Box })
    }
    input.dispose()
    output.dispose()
  }
  lines.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
  return { lines, limited, ms: Math.round(performance.now() - start) }
}
scope.onmessage = async (event: MessageEvent<EngineJob>) => {
  try {
    const job = event.data
    if (job.type === 'init') {
      await init(job.url, job.embedded)
      send({ type: 'ready' })
    } else if (job.type === 'speech') send({ type: 'spoken', cues: await hear(job.pcm, job.embedded) })
    else send({ type: 'read', reading: await run(job.image) })
  } catch (error) {
    const known = error instanceof Error && /[\u4e00-\u9fa5]/.test(error.message)
    if (import.meta.env.DEV) console.error(error)
    send({
      type: 'error',
      message: known
        ? (error as Error).message
        : event.data.type === 'init'
          ? failLoad
          : event.data.type === 'speech'
            ? speechFailure
            : '该帧无法识别，请重试或更换浏览器。',
    })
  }
}
