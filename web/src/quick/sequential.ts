/*! Video container and decoding adapter: Mediabunny 1.66.8, MPL 2.0.
 * Unmodified source: https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz
 */
import { BlobSource, CanvasSink, Input, MP4, QTFF, WEBM } from 'mediabunny'
import { precise } from './media'
import { sketch } from './planner'
import type { Slide } from './planner'
import type { Clip } from './types'

/** Stream display samples through two reusable canvases. Keep only local-contrast
 * sketches. The OCR step subsequently reopens selected times on the playback timeline.
 */
export async function sequential(clip: Clip, signal: AbortSignal, progress: (n: number, t: number) => void) {
  signal.throwIfAborted()
  if (typeof VideoDecoder === 'undefined') throw Error('No browser video decoder')
  const input = new Input({ formats: [MP4, QTFF, WEBM], source: new BlobSource(clip.file) })
  const close = () => input.dispose()
  signal.addEventListener('abort', close, { once: true })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error('Track not supported')
    const width = await track.getDisplayWidth(),
      height = await track.getDisplayHeight()
    if (Math.abs(width / height - clip.width / clip.height) > 0.035 || width * height > 9000000)
      throw Error('Ambiguous geometry')
    const scale = Math.min(1, 176 / Math.max(width, height))
    const sink = new CanvasSink(track, {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      fit: 'fill',
      poolSize: 2,
    })
    const frames: Slide[] = []
    let end = 0,
      start = Infinity
    for await (const sample of sink.canvases()) {
      signal.throwIfAborted()
      if (frames.length >= 5400) throw Error('Too many samples')
      const { canvas, timestamp, duration } = sample
      if (
        !Number.isFinite(timestamp) ||
        !Number.isFinite(duration) ||
        duration < 0 ||
        timestamp > clip.duration + 0.2
      )
        throw Error('Invalid timing')
      if (timestamp + duration <= 0) continue
      start = Math.min(start, timestamp)
      end = Math.max(end, timestamp + duration)
      const time = precise(
        Math.max(0, Math.min(timestamp + Math.min(duration / 2, 0.05), clip.duration - 0.003)),
      )
      if (frames.length && time <= frames[frames.length - 1].time) throw Error('Non-monotone samples')
      const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
        CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
      if (!ctx) throw Error('No pixel context')
      frames.push({ time, edges: sketch(ctx.getImageData(0, 0, canvas.width, canvas.height)) })
      if (frames.length % 8 === 1) progress(frames.length, time)
    }
    if (!frames.length || start > 0.25 || Math.abs(end - clip.duration) > Math.max(0.32, clip.duration * 0.035))
      throw Error('Decoder coverage differs from preview')
    progress(frames.length, clip.duration)
    return frames
  } finally {
    signal.removeEventListener('abort', close)
    if (!signal.aborted) close()
  }
}
