import * as ort from 'onnxruntime-web/wasm'
import type { Cue } from './types'

// Kaldi-style 16 kHz log mel features. All calculation happens in the inference worker.
const N = 512,
  WINDOW = 400,
  SHIFT = 160,
  BINS = 80,
  CHUNK = 64,
  CONTEXT = 77
const windowWeights = Float64Array.from({ length: WINDOW }, (_, n) =>
  Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (WINDOW - 1)), 0.85),
)
const cos = Float64Array.from({ length: N / 2 }, (_, n) => Math.cos((-2 * Math.PI * n) / N))
const sin = Float64Array.from({ length: N / 2 }, (_, n) => Math.sin((-2 * Math.PI * n) / N))
const reversed = Uint16Array.from({ length: N }, (_, n) => {
  let result = 0
  for (let b = 0; b < 9; b++) {
    result = result * 2 + (n & 1)
    n >>= 1
  }
  return result
})
function fft(real: Float64Array, imag: Float64Array) {
  for (let width = 2; width <= N; width *= 2) {
    const step = N / width,
      half = width >> 1
    for (let start = 0; start < N; start += width) {
      for (let j = 0; j < half; j++) {
        const x = start + j,
          y = x + half,
          k = j * step
        const re = real[y] * cos[k] - imag[y] * sin[k],
          im = imag[y] * cos[k] + real[y] * sin[k]
        real[y] = real[x] - re
        imag[y] = imag[x] - im
        real[x] += re
        imag[x] += im
      }
    }
  }
}
const mel = (f: number) => 1127 * Math.log(1 + f / 700)
const lo = mel(20),
  delta = (mel(7600) - lo) / (BINS + 1)
const weights = Array.from({ length: BINS }, (_, index) => {
  const center = lo + (index + 1) * delta,
    points: { k: number; v: number }[] = []
  for (let k = 0; k < N / 2; k++) {
    const v = 1 - Math.abs(mel((k * 16000) / N) - center) / delta
    if (v > 0) points.push({ k, v })
  }
  return points
})
export function fbank(pcm: Float32Array) {
  const count = Math.ceil(pcm.length / SHIFT) + 96
  const features = new Float32Array(count * BINS),
    signal = new Float64Array(WINDOW)
  const real = new Float64Array(N),
    imag = new Float64Array(N)
  for (let t = 0; t < count; t++) {
    const origin = SHIFT * t + (SHIFT - WINDOW) / 2
    let sum = 0
    for (let i = 0; i < WINDOW; i++) {
      const sample = origin + i
      const value = pcm[sample >= 0 ? sample : -sample - 1] || 0
      signal[i] = value
      sum += value
    }
    const dc = sum / WINDOW
    real.fill(0)
    imag.fill(0)
    for (let i = 0; i < WINDOW; i++) {
      const y = signal[i] - dc - 0.97 * (signal[i === 0 ? 0 : i - 1] - dc)
      real[reversed[i]] = y * windowWeights[i]
    }
    fft(real, imag)
    for (let k = 0; k < N / 2; k++) real[k] = real[k] * real[k] + imag[k] * imag[k]
    for (let k = 0; k < BINS; k++) {
      let energy = 0
      for (const point of weights[k]) energy += point.v * real[point.k]
      features[t * BINS + k] = Math.log(Math.max(1.1920928955078125e-7, energy))
    }
  }
  return features
}

// Map the published Icefall printable byte alphabet back to UTF-8. A single character may
// span multiple CTC tokens. Keep its first acoustic timestamp, including across chunk edges.
const bytes = new Map<string, number>()
for (const [a, b] of [
  [256, 287],
  [32, 126],
  [288, 305],
  [308, 318],
  [321, 328],
  [330, 382],
  [384, 422],
]) {
  for (let code = a; code <= b; code++) bytes.set(String.fromCodePoint(code), bytes.size)
}
export type Token = { id: number; time: number; confidence: number }
export function transcript(tokens: Token[], symbols: string[], duration: number): Cue[] {
  const pieces: { text: string; at: number; score: number }[] = []
  const decoder = new TextDecoder()
  let start = -1,
    score = 1
  for (const token of tokens) {
    if (token.id < 3) continue
    for (const part of symbols[token.id] || '') {
      if (part === '▁') continue
      const byte = bytes.get(part)
      if (byte === undefined) continue
      if (start < 0) start = token.time
      score = Math.min(score, token.confidence)
      const text = decoder.decode(Uint8Array.of(byte), { stream: true })
      if (text) {
        const clean = text.replace(/\uFFFD/g, '')
        if (clean) pieces.push({ text: clean, at: start, score })
        start = -1
        score = 1
      }
    }
  }
  const out: Cue[] = []
  let buffer: typeof pieces = []
  function flush() {
    if (!buffer.length) return
    const from = Math.max(0, buffer[0].at - 0.22)
    const to = Math.min(duration, buffer[buffer.length - 1].at + 0.38)
    if (to > from)
      out.push({
        text: buffer.map((c) => c.text).join(''),
        start: +from.toFixed(3),
        end: +to.toFixed(3),
        score: +(buffer.reduce((a, p) => a + p.score, 0) / buffer.length).toFixed(3),
        source: 'voice',
      })
    buffer = []
  }
  for (const piece of pieces) {
    const last = buffer.at(-1)
    const inNumber =
      last &&
      /[〇零一二三四五六七八九十百千万两点0-9]$/.test(last.text) &&
      /^[〇零一二三四五六七八九十百千万两点0-9元块角毛]/.test(piece.text)
    if (last && !inNumber && (piece.at - last.at > 0.4 || buffer.length >= 24)) flush()
    buffer.push(piece)
  }
  flush()
  return out
}
function emptyState(session: ort.InferenceSession) {
  const state: Record<string, ort.Tensor> = {}
  for (let i = 1; i < session.inputNames.length; i++) {
    const name = session.inputNames[i],
      meta = session.inputMetadata[i]
    if (!meta.isTensor) throw Error('语音模型状态异常。')
    const shape = meta.shape.map((n) => (typeof n === 'number' ? n : 1))
    const length = shape.reduce((v, n) => v * n, 1)
    state[name] =
      meta.type === 'int64'
        ? new ort.Tensor('int64', new BigInt64Array(length), shape)
        : new ort.Tensor('float32', new Float32Array(length), shape)
  }
  return state
}

export async function transcribe(
  model: ort.InferenceSession,
  alphabet: string,
  pcm: Float32Array,
  progress: (v: number) => void,
) {
  const symbols: string[] = []
  for (const line of alphabet.trimEnd().split(/\r?\n/)) {
    const idx = line.lastIndexOf(' ')
    symbols[+line.slice(idx + 1)] = line.slice(0, idx)
  }
  if (symbols.length !== 1000) throw Error('语音字表不匹配。')
  const inputNames = model.inputNames,
    outputNames = model.outputNames
  const features = fbank(pcm),
    size = Math.floor(features.length / BINS)
  const state = emptyState(model),
    tokens: Token[] = []
  let previous = 0
  try {
    for (let n = 0; n + CONTEXT <= size; n += CHUNK) {
      state[inputNames[0]] = new ort.Tensor('float32', features.subarray(n * BINS, (n + CONTEXT) * BINS), [
        1,
        CONTEXT,
        BINS,
      ])
      const outputs = await model.run(state)
      for (let j = 1; j < inputNames.length; j++) {
        const name = inputNames[j]
        state[name].dispose()
        state[name] = outputs[outputNames[j]]
      }
      state[inputNames[0]].dispose()
      delete state[inputNames[0]]
      const out = outputs[outputNames[0]],
        log = out.data as Float32Array
      const steps = out.dims[1],
        classes = out.dims[2]
      for (let j = 0; j < steps; j++) {
        const offset = classes * j
        let id = 0
        for (let k = 1; k < classes; k++) if (log[offset + k] > log[offset + id]) id = k
        if (id > 0 && id !== previous)
          tokens.push({ id, time: n / 100 + j * 0.04, confidence: Math.exp(log[offset + id]) })
        previous = id
      }
      out.dispose()
      progress(Math.min(1, (n + CHUNK) / (size - CONTEXT + 1)))
    }
  } finally {
    Object.values(state).forEach((t) => t.dispose())
  }
  return transcript(tokens, symbols, pcm.length / 16000)
}
