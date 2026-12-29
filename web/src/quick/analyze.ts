import { audioTrack, mb, openMedia, pixels, precise, release, seek, timeOf } from './media'
import { budget, plan, rank, revisit, sketch, slots } from './planner'
import type { Slide } from './planner'
import type { Brief, Clip, Cue, Embedded, EngineJob, EngineResult, Frame, Phase, Session } from './types'
import { CACHE, enginePath, SPEECH, VISION } from './weights'

type Update = (p: Phase) => void
import { portable } from './source'
function embeddedBytes(name: string) {
  const block = document.getElementById('engine:' + name)
  if (!block?.textContent) throw Error('便携版缺少内置引擎，请重新下载解压。')
  const binary = atob(block.textContent)
  const result = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i)
  return result.buffer
}
function embeddedVoice(input: typeof VISION | typeof SPEECH): Embedded | undefined {
  if (!portable) return
  return Object.fromEntries(input.map((asset) => [asset[0], embeddedBytes(asset[0])]))
}
const defaults = '本机识别意外停止。请关闭占用内存的其他页面后重试，或换用桌面版 Chrome / Edge。'
export function explain(e: unknown, fallback = defaults) {
  return e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message) ? e.message : fallback
}
export function supported() {
  return (
    window.isSecureContext &&
    !!window.crypto?.subtle &&
    'Worker' in window &&
    'OffscreenCanvas' in window &&
    'WebAssembly' in window
  )
}
export async function cacheStatus() {
  try {
    if (!('caches' in window) || !(await caches.has(CACHE))) return { vision: false, voice: false }
    const keys = new Set((await (await caches.open(CACHE)).keys()).map((r) => r.url))
    const ok = (a: readonly [string, number, string]) => keys.has(new URL(a[0], enginePath()).href)
    return { vision: VISION.every(ok), voice: SPEECH.every(ok) }
  } catch {
    return { vision: false, voice: false }
  }
}
export async function clearCache() {
  if (!('caches' in window)) throw Error('当前浏览器未开放模型缓存。')
  await caches.delete(CACHE)
}
function createInference(signal: AbortSignal, update: Update) {
  signal.throwIfAborted()
  if (!supported())
    throw Error('需要 HTTPS 或本机回环地址，以及支持 WebAssembly 的较新浏览器。建议使用桌面版 Chrome 或 Edge。')
  const workerUrl = portable
    ? URL.createObjectURL(new Blob([embeddedBytes('worker.js')], { type: 'text/javascript' }))
    : ''
  const worker = portable
    ? new Worker(workerUrl, { name: 'CutPact 便携检测' })
    : new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'CutPact 本机检测' })
  let unusable = false
  worker.addEventListener('error', () => {
    unusable = true
  })
  function call(job: EngineJob, transfer: Transferable[] = []) {
    if (unusable) throw Error(defaults)
    signal.throwIfAborted()
    return new Promise<EngineResult>((resolve, reject) => {
      let timer = 0
      const end = (result?: EngineResult, error?: Error) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        worker.onmessage = null
        worker.onerror = null
        worker.onmessageerror = null
        if (result) resolve(result)
        else reject(error || Error(defaults))
      }
      const abort = () => end(undefined, new DOMException('已取消', 'AbortError'))
      const refresh = () => {
        clearTimeout(timer)
        timer = window.setTimeout(
          () => end(undefined, Error('本机处理长时间没有响应。请检查网络与可用内存后重试。')),
          180000,
        )
      }
      signal.addEventListener('abort', abort, { once: true })
      worker.onerror = worker.onmessageerror = () => end()
      worker.onmessage = (event: MessageEvent<EngineResult>) => {
        const r = event.data
        refresh()
        if (r.type === 'progress') {
          const voice = job.type === 'speech'
          update({
            label: voice ? '准备普通话模型' : '准备画面识别引擎',
            detail:
              mb(r.loaded) +
              ' / ' +
              mb(r.total) +
              ' · ' +
              {
                cache: '读取本机缓存',
                download: '正在下载，素材留在本机',
                retry: '网络中断，正在重连',
                resume: '正在续传模型文件',
                check: '校验本机文件',
              }[r.stage || 'check'],
            value: (voice ? 0.18 : 0.015) + (voice ? 0.095 : 0.14) * (r.loaded / r.total),
          })
        } else if (r.type === 'hearing') {
          update({ label: '听取普通话口播', detail: '生成可回听的时间片段', value: 0.28 + 0.1 * r.value })
        } else if (r.type === 'error') end(undefined, Error(r.message))
        else end(r)
      }
      refresh()
      try {
        worker.postMessage(job, transfer)
      } catch {
        end()
      }
    })
  }
  return {
    async ready() {
      update({
        label: '准备画面识别引擎',
        detail: portable ? '校验内置引擎，素材保留在本机' : '首次使用需要下载，素材保留在本机',
        value: 0.01,
      })
      const embedded = embeddedVoice(VISION)
      if (
        (
          await call(
            { type: 'init', url: portable ? '' : enginePath(), embedded },
            Object.values(embedded || {}),
          )
        ).type !== 'ready'
      )
        throw Error(defaults)
    },
    async speech(pcm: Float32Array) {
      const embedded = embeddedVoice(SPEECH)
      const r = await call({ type: 'speech', pcm, embedded }, [pcm.buffer, ...Object.values(embedded || {})])
      if (r.type !== 'spoken') throw Error(defaults)
      return r.cues
    },
    async read(image: ImageData) {
      const r = await call({ type: 'read', image }, [image.data.buffer])
      if (r.type !== 'read') throw Error(defaults)
      return r.reading
    },
    stop() {
      worker.terminate()
      if (workerUrl) URL.revokeObjectURL(workerUrl)
    },
  }
}
export async function withEngine<T>(
  clip: Clip,
  signal: AbortSignal,
  update: Update,
  fn: (engine: ReturnType<typeof createInference>, media: HTMLImageElement | HTMLVideoElement) => Promise<T>,
) {
  const media = await openMedia(clip.url, clip.poster, signal)
  try {
    const engine = createInference(signal, update)
    try {
      await engine.ready()
      return await fn(engine, media)
    } finally {
      engine.stop()
    }
  } finally {
    release(media)
  }
}
export async function analyze(
  clip: Clip,
  spec: Brief,
  captions: Cue[],
  signal: AbortSignal,
  update: Update,
  restoredTimes: number[] = [],
): Promise<Session> {
  const started = performance.now()
  return withEngine(clip, signal, update, async (engine, media) => {
    const duration = clip.duration,
      frames: Frame[] = [],
      warnings: string[] = []
    const cues: Cue[] = clip.poster ? [] : [...captions]
    if (!clip.poster && spec.voice) {
      try {
        update({ label: '读取音轨', detail: '在本机解码为单声道音频', value: 0.17 })
        const pcm = await audioTrack(clip, signal)
        const heard = await engine.speech(pcm)
        if (!heard.length) warnings.push('未识别出可用的普通话口播，请回听原声。')
        cues.push(...heard)
      } catch (e) {
        signal.throwIfAborted()
        warnings.push('口播未核对。' + explain(e, '音轨解码或普通话模型加载失败。'))
      }
    }
    cues.sort((a, b) => a.start - b.start)
    let scan: Slide[] = []
    let scanMode: Session['scanMode'] = clip.poster ? 'cover' : 'quick'
    if (!clip.poster && spec.thorough) {
      try {
        update({ label: '准备逐帧扫描', detail: '打开本机视频解码器', value: 0.39 })
        const { sequential } = await import('./sequential')
        scan = await sequential(clip, signal, (n, t) =>
          update({
            label: '逐帧寻找短时贴片',
            detail: '已浏览 ' + n + ' 帧 · ' + timeOf(t),
            value: 0.39 + 0.13 * (t / duration),
          }),
        )
        scanMode = 'sequential'
      } catch {
        signal.throwIfAborted()
        scanMode = 'fallback'
        warnings.push('当前文件或设备不支持连续逐帧扫描，已改用较密的时间点抽查。')
      }
    }
    if (!clip.poster && !scan.length) {
      const tiny = pixels(clip, 176)
      const points = slots(duration, spec.thorough)
      for (const time of points) {
        await seek(media, time, signal)
        scan.push({ time, edges: sketch(tiny.draw(media)) })
        update({
          label: '寻找一闪而过的文字',
          detail: '浏览画面 ' + scan.length + ' / ' + points.length,
          value: 0.39 + (0.13 * scan.length) / points.length,
        })
      }
    }
    const ranked = rank(scan)
    const total = clip.poster ? 1 : Math.min(ranked.length, budget(duration, spec.thorough))
    const first = clip.poster
      ? [{ index: 0, time: 0, reason: '封面' }]
      : plan(ranked, Math.ceil(0.76 * total), cues)
    const full = pixels(clip, 1440)
    const read = async (time: number, reason: string, second: boolean) => {
      update({
        label: second ? '根据首轮结果补查' : '核对画面文字',
        detail:
          reason +
          ' · ' +
          (clip.poster ? '图片' : timeOf(time)) +
          ' · ' +
          (frames.length + 1) +
          ' / ' +
          (total + restoredTimes.length),
        value: 0.52 + (0.47 * frames.length) / (total + restoredTimes.length),
      })
      await seek(media, time, signal)
      const reading = await engine.read(full.draw(media))
      frames.push({ ...reading, time, reason, thumb: full.thumb() })
    }
    for (const item of first) await read(item.time, item.reason, false)
    for (const item of revisit(ranked, total, first, frames, cues, spec, duration))
      await read(item.time, item.reason, true)
    if (!clip.poster)
      for (const t of restoredTimes.slice(0, 8)) {
        if (t >= 0 && t < duration && !frames.some((f) => Math.abs(f.time - t) < 0.001))
          await read(t, '手动补查', true)
      }
    signal.throwIfAborted()
    frames.sort((a, b) => a.time - b.time)
    if (frames.some((f) => f.limited)) warnings.push('部分画面文字密集，每帧最多检查 22 个文字区域。')
    if (!frames.some((f) => f.lines.length)) warnings.push('没有读到清晰的画面文字，不能据此判断文案是否出现。')
    update({ label: '整理核对结果', detail: '生成带时间点的本机记录', value: 1 })
    return {
      spec,
      frames,
      cues,
      warnings,
      duration,
      poster: clip.poster,
      sampleCount: scan.length || 1,
      scanMode,
      took: precise((performance.now() - started) / 1000),
    }
  })
}

export async function addFrame(clip: Clip, at: number, signal: AbortSignal, update: Update): Promise<Frame> {
  return withEngine(clip, signal, update, async (engine, media) => {
    const time = Math.max(0, Math.min(at, clip.duration - 0.003))
    await seek(media, time, signal)
    const full = pixels(clip, 1440)
    update({ label: '补查指定画面', detail: timeOf(time), value: 0.62 })
    const reading = await engine.read(full.draw(media))
    return { ...reading, time: precise(time), reason: '手动补查', thumb: full.thumb() }
  })
}
