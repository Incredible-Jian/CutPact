import type { Clip, Cue } from './types'

export const ACCEPT = 'video/mp4,video/webm,video/quicktime,image/jpeg,image/png,.mov,.m4v'
export const unsupported = '当前浏览器无法解码这份素材。请换用 H.264 + AAC 的 MP4，或 JPG、PNG 图片。'
export const precise = (secs: number) => Math.round(secs * 1000) / 1000
export const timeOf = (secs: number) => {
  const n = Math.max(0, Math.round(secs * 100))
  return (
    String(Math.floor(n / 6000)).padStart(2, '0') +
    ':' +
    String(Math.floor(n / 100) % 60).padStart(2, '0') +
    '.' +
    String(n % 100).padStart(2, '0')
  )
}
export const mb = (n: number) => (n / 1000000).toFixed(1) + ' MB'
const TIMEOUT = 16000
const aborted = () => new DOMException('已取消', 'AbortError')
const magic = (data: Uint8Array, offset: number, ...seq: number[]) =>
  seq.every((n, i) => data[i + offset] === n)
function mediaType(data: Uint8Array) {
  if (magic(data, 0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (magic(data, 0, 137, 80, 78, 71, 13, 10, 26, 10)) return 'image/png'
  if (magic(data, 0, 0x1a, 0x45, 0xdf, 0xa3)) return 'video/webm'
  if (
    data.length >= 12 &&
    ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(String.fromCharCode(...data.slice(4, 8)))
  ) {
    return magic(data, 8, 113, 116, 32, 32) ? 'video/quicktime' : 'video/mp4'
  }
  throw Error('仅支持 MP4、MOV、WebM 视频和 JPG、PNG 图片。请确认选中的是素材原件。')
}
function guardImage(data: Uint8Array, type: string) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const allowed = (w: number, h: number) => {
    if (!w || !h || w * h > 24000000 || Math.max(w, h) > 11000)
      throw Error('封面分辨率过大或无法读取，请缩小到 2400 万像素以内。')
  }
  if (type === 'image/png' && data.length >= 24) return allowed(view.getUint32(16), view.getUint32(20))
  if (type === 'image/jpeg') {
    let i = 2
    while (i + 9 < data.length && data[i] === 255) {
      while (data[i] === 255) i++
      if (i + 8 >= data.length) break
      const marker = data[i++]
      if (marker === 0xda || marker === 0xd9) break
      const length = view.getUint16(i)
      if (length < 2) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return allowed(view.getUint16(i + 5), view.getUint16(i + 3))
      i += length
    }
  }
  throw Error('图片头信息不完整。请重新导出 JPG 或 PNG 后再试。')
}
function once(el: HTMLVideoElement | HTMLImageElement, event: string, signal: AbortSignal, start: () => void) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const done = (reason?: Error) => {
      clearTimeout(timer)
      el.removeEventListener('error', error)
      el.removeEventListener(event, ok)
      signal.removeEventListener('abort', cancel)
      if (reason) reject(reason)
      else resolve()
    }
    const timer = window.setTimeout(
      () => done(Error('素材解码超时。请保持当前标签页打开，或换用 H.264 格式的 MP4。')),
      TIMEOUT,
    )
    const error = () => done(Error(unsupported))
    const ok = () => done()
    const cancel = () => done(aborted())
    el.addEventListener(event, ok)
    el.addEventListener('error', error)
    signal.addEventListener('abort', cancel)
    try {
      start()
    } catch {
      error()
    }
  })
}

export async function openMedia(url: string, poster: boolean, signal: AbortSignal) {
  const media = poster ? new Image() : document.createElement('video')
  if (media instanceof HTMLVideoElement) {
    media.muted = true
    media.preload = 'auto'
    media.playsInline = true
  }
  try {
    await once(media, poster ? 'load' : 'loadeddata', signal, () => {
      media.src = url
    })
    return media
  } catch (e) {
    release(media)
    throw e
  }
}
export function release(media: HTMLVideoElement | HTMLImageElement) {
  media.removeAttribute('src')
  if (media instanceof HTMLVideoElement) media.load()
}
export async function inspect(file: File, signal: AbortSignal): Promise<Clip> {
  if (!file.size || file.size > 200000000) throw Error('请选择非空文件，视频不超过 200 MB。')
  const data = new Uint8Array(await file.slice(0, 524288).arrayBuffer())
  signal.throwIfAborted()
  const type = mediaType(data),
    poster = type.startsWith('image/')
  if (poster) {
    if (file.size > 20000000) throw Error('单张封面最大 20 MB。')
    guardImage(data, type)
  }
  const url = URL.createObjectURL(file.slice(0, file.size, type))
  try {
    const media = await openMedia(url, poster, signal)
    try {
      const [width, height, duration] =
        media instanceof HTMLVideoElement
          ? [media.videoWidth, media.videoHeight, media.duration]
          : [media.naturalWidth, media.naturalHeight, 0]
      if (!poster && (!Number.isFinite(duration) || duration <= 0 || duration > 90.05))
        throw Error('网页版支持 90 秒内的短片。更长的视频请先裁剪，或在团队工作台中处理。')
      if (Math.min(width, height) < 32) throw Error('画面缺失或分辨率过低，请选择带画面的视频或封面。')
      if (!poster && (width * height > 9000000 || Math.max(width, height) > 4608))
        throw Error('视频分辨率超过 4K，请先导出较小的副本。')
      return { url, width, height, duration, poster, file }
    } finally {
      release(media)
    }
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
}
export async function seek(media: HTMLVideoElement | HTMLImageElement, time: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (media instanceof HTMLVideoElement) {
    const t = Math.max(0, Math.min(time, media.duration - 0.003))
    if (Math.abs(media.currentTime - t) < 0.0005 && !media.seeking && media.readyState >= 2) return
    await once(media, 'seeked', signal, () => {
      media.currentTime = t
    })
    if (media.readyState < 2) await once(media, 'loadeddata', signal, () => {})
  }
}
export function pixels(clip: Clip, long: number) {
  const fac = Math.min(1, long / Math.max(clip.width, clip.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(clip.width * fac))
  canvas.height = Math.max(1, Math.round(clip.height * fac))
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
  if (!ctx) throw Error('当前浏览器无法读取画面，请使用较新的 Chrome 或 Edge。')
  ctx.imageSmoothingQuality = 'high'
  return {
    draw(media: HTMLVideoElement | HTMLImageElement) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(media, 0, 0, canvas.width, canvas.height)
      return ctx.getImageData(0, 0, canvas.width, canvas.height)
    },
    thumb() {
      const preview = document.createElement('canvas')
      const scale = Math.min(1, 620 / Math.max(canvas.width, canvas.height))
      preview.width = Math.max(1, Math.round(canvas.width * scale))
      preview.height = Math.max(1, Math.round(canvas.height * scale))
      const out = preview.getContext('2d')!
      out.imageSmoothingQuality = 'high'
      out.drawImage(canvas, 0, 0, preview.width, preview.height)
      return preview.toDataURL('image/jpeg', 0.84)
    },
  }
}

export async function audioTrack(clip: Clip, signal: AbortSignal): Promise<Float32Array> {
  if (!('OfflineAudioContext' in window)) throw Error('此浏览器无法在本机解码音轨。')
  const ctx = new OfflineAudioContext(1, 128, 16000)
  const input = await clip.file.arrayBuffer()
  signal.throwIfAborted()
  let audio: AudioBuffer
  try {
    audio = await ctx.decodeAudioData(input)
  } catch {
    throw Error('未读到音轨，或浏览器不支持这条音轨。')
  }
  signal.throwIfAborted()
  if (!audio.length || !audio.numberOfChannels || audio.duration > 92 || audio.sampleRate !== 16000)
    throw Error('无法读取有效的普通话音轨。')
  if (Math.abs(audio.duration - clip.duration) > Math.max(0.9, clip.duration * 0.075))
    throw Error('音画时长差异过大，请先核对音轨或导入字幕。')
  const pcm = new Float32Array(audio.length)
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c)
    for (let j = 0; j < audio.length; j++) pcm[j] += channel[j] / audio.numberOfChannels
  }
  let energy = 0
  for (const value of pcm) energy += value * value
  if (energy < pcm.length * 1e-8) throw Error('音轨接近静音。')
  return pcm
}
const stamp = (s: string) => {
  const parts = s.replace(',', '.').split(':').map(Number)
  if (parts.length < 2 || parts.length > 3 || parts.at(-1)! >= 60 || parts.at(-2)! >= 60) return NaN
  return parts.reduce((value, n) => value * 60 + n, 0)
}
export function captions(raw: string, duration: number): Cue[] {
  const rows: Cue[] = []
  const timestamp =
    /^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})(?:\s+.*)?$/
  if (raw.includes('\ufffd')) throw Error('字幕编码异常，请另存为 UTF-8 后重试。')
  for (const block of raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n[ \t]*\n+/)) {
    const lines = block.split('\n').map((s) => s.trim())
    const marker = lines.findIndex((t) => t.includes('-->'))
    if (marker < 0 && /^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(lines[0])) continue
    const hit = lines[marker]?.match(timestamp)
    if (!hit || marker > 1 || lines.slice(marker + 1).some((l) => l.includes('-->')))
      throw Error('无法解析某条字幕的时间。请检查 SRT / WebVTT 的时间码和空行。')
    const start = stamp(hit[1]),
      end = stamp(hit[2])
    const text = lines
      .slice(marker + 1)
      .join(' ')
      .replace(/<[^>]{0,100}>/g, '')
      .trim()
    if (
      !(start >= 0 && start < end && start < duration && end <= duration + 0.75) ||
      !text ||
      text.length > 500
    )
      throw Error('存在空字幕、过长字幕或超出视频时长的时间码，请校对后导入。')
    rows.push({ start, end: Math.min(duration, end), text, source: 'captions', score: null })
  }
  if (!rows.length || rows.length > 500) throw Error('请导入有时间轴的 UTF-8 字幕，最多 500 条。')
  return rows.sort((a, b) => a.start - b.start)
}
