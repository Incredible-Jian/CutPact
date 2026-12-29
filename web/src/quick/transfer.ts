// The worker only supplies fixed, same-origin assets from weights.ts. Partial bytes stay
// in the running task. Only the exact file pinned by the build can enter Cache Storage.
export type LoadStage = 'cache' | 'download' | 'retry' | 'resume' | 'check'
type Progress = (offset: number, stage: LoadStage) => void
type Pinned = readonly [string, number, string]
type Options = { request?: typeof fetch; idleMs?: number; backoff?: readonly number[] }

class InvalidAsset extends Error {}
const invalid = '模型文件不完整或校验失败。请重新加载引擎。'
const failed = '无法加载本机识别引擎。请检查网络后重试，已校验的文件可以复用。'

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}

export async function verifiedAsset(
  base: URL,
  [file, size, expected]: Pinned,
  cache: Cache | undefined,
  signal: AbortSignal,
  progress: Progress,
  { request = fetch, idleMs = 45000, backoff = [750, 2000] }: Options = {},
) {
  signal.throwIfAborted()
  const url = new URL(file, base)
  const cached = await cache?.match(url).catch(() => undefined)
  const data = new Uint8Array(size)
  let offset = 0
  let identity = true
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    if (attempt) {
      // Range refers to the transferred representation. A compressed body has been
      // decoded by fetch(), so its in-memory byte count is not a valid Range offset.
      if (!identity || offset >= size) offset = 0
      progress(offset, 'retry')
      await wait(backoff[attempt - 1], signal)
    }
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const interrupt = () => ctrl.abort()
    const touch = () => {
      clearTimeout(timer)
      timer = setTimeout(interrupt, idleMs)
    }
    signal.addEventListener('abort', interrupt, { once: true })
    touch()
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try {
      const range = offset > 0
      progress(offset, cached ? 'cache' : range ? 'resume' : 'download')
      const response =
        cached ||
        (await request(url, {
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          signal: ctrl.signal,
          headers: range ? { Range: 'bytes=' + offset + '-' } : {},
        }))
      identity = (response.headers.get('content-encoding') || 'identity').toLowerCase() === 'identity'
      if (
        !cached &&
        (response.status === 408 || response.status >= 500) &&
        !response.headers.has('retry-after')
      ) {
        void response.body?.cancel().catch(() => {})
        throw Error(failed)
      }
      if (response.status === 206) {
        if (
          !range ||
          !identity ||
          response.headers.get('content-range') !== 'bytes ' + offset + '-' + (size - 1) + '/' + size
        )
          throw new InvalidAsset(invalid)
      } else if (response.status === 200) {
        // A server may ignore Range. Consume its entire new representation from zero.
        if (range) progress(0, 'download')
        offset = 0
      } else throw new InvalidAsset(failed)
      if (!response.body) throw new InvalidAsset(invalid)
      reader = response.body.getReader()
      touch()
      while (true) {
        const { value, done } = await reader.read()
        signal.throwIfAborted()
        if (done) break
        if (!value.length) continue
        touch()
        if (offset + value.length > size) throw new InvalidAsset(invalid)
        data.set(value, offset)
        offset += value.length
        progress(offset, cached ? 'cache' : range && response.status === 206 ? 'resume' : 'download')
      }
      if (offset !== size) throw new InvalidAsset(invalid)
      break
    } catch (error) {
      ctrl.abort()
      void reader?.cancel().catch(() => {})
      signal.throwIfAborted()
      if (cached) await cache?.delete(url).catch(() => false)
      if (error instanceof InvalidAsset) throw error
      if (cached || attempt >= backoff.length) throw Error(failed)
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', interrupt)
    }
  }
  progress(size, 'check')
  const hash = await crypto.subtle.digest('SHA-256', data)
  signal.throwIfAborted()
  if (Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('') !== expected) {
    if (cached) await cache?.delete(url).catch(() => false)
    throw new InvalidAsset(invalid)
  }
  if (!cached) await cache?.put(url, new Response(data)).catch(() => undefined)
  return data
}
