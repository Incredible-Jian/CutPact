const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { outputFiles } = require('esbuild').buildSync({
  entryPoints: [require.resolve('./src/quick/transfer.ts')],
  bundle: true,
  format: 'cjs',
  target: 'node22',
  write: false,
})
const mod = { exports: {} }
new Function('module', outputFiles[0].text)(mod)
const { verifiedAsset } = mod.exports
const base = new URL('https://example.test/site/engine/')
const content = Buffer.from('model-for-a-local-test')
const asset = ['test.bin', content.length, createHash('sha256').update(content).digest('hex')]
const first = 7
const remainder = (start = first) =>
  new Response(content.subarray(first), {
    status: 206,
    headers: { 'content-range': 'bytes ' + start + '-' + (content.length - 1) + '/' + content.length },
  })
function interrupted(encoding) {
  let sent = false
  const body = new ReadableStream({
    pull(c) {
      if (sent) return c.error(new TypeError('interrupted'))
      c.enqueue(content.subarray(0, first))
      sent = true
    },
  })
  return new Response(body, { headers: encoding ? { 'content-encoding': encoding } : {} })
}
function simulate(request, config = {}) {
  const { cached, controller = new AbortController(), ...options } = config
  const calls = [],
    progress = [],
    stored = [],
    evicted = []
  const cache = {
    async match() {
      return cached
    },
    async put(url, res) {
      stored.push([url.href, Buffer.from(await res.arrayBuffer())])
    },
    async delete(url) {
      evicted.push(url.href)
      return true
    },
  }
  const task = verifiedAsset(
    base,
    asset,
    cache,
    controller.signal,
    (count, phase) => progress.push([count, phase]),
    {
      backoff: [0, 0],
      ...options,
      request: async (url, init) => {
        calls.push([url.href, init])
        return request(calls.length, init)
      },
    },
  )
  return { calls, progress, stored, evicted, task }
}
test('resume an interrupted identity response at the verified byte boundary and cache the whole file', async () => {
  const r = simulate((n) => (n === 1 ? interrupted() : remainder()))
  assert.deepEqual(Buffer.from(await r.task), content)
  assert.equal(r.calls.length, 2)
  for (const [url, init] of r.calls) {
    assert.equal(url, base + 'test.bin')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.body, undefined)
  }
  assert.deepEqual(r.calls[1][1].headers, { Range: 'bytes=' + first + '-' })
  assert.deepEqual(r.stored, [[base + 'test.bin', content]])
  assert.ok(r.progress.some(([n, s]) => n === first && s === 'retry'))
  assert.ok(r.progress.some(([n, s]) => n === content.length && s === 'resume'))
  assert.equal(Math.max(...r.progress.map(([n]) => n)), content.length)
})
test('a full 200 on retry replaces the prefix, and compressed streams restart at zero', async () => {
  for (const encoding of [undefined, 'gzip', 'br']) {
    const r = simulate((n) => (n === 1 ? interrupted(encoding) : new Response(content)))
    assert.deepEqual(Buffer.from(await r.task), content)
    assert.equal(r.calls[1][1].headers.Range, encoding ? undefined : 'bytes=' + first + '-')
    assert.equal(r.stored.length, 1)
  }
})
test('never accept a wrong range, damaged bytes, invalid length or unexpected partial status', async () => {
  for (const next of [
    () => remainder(0),
    () => new Response(Buffer.alloc(content.length)),
    () => new Response(content.subarray(1)),
    () => new Response(Buffer.concat([content, content])),
  ]) {
    const r = simulate((n) => (n === 1 ? interrupted() : next()))
    await assert.rejects(r.task, /校验失败/)
    assert.equal(r.calls.length, 2)
    assert.equal(r.stored.length, 0)
  }
  const r = simulate(() => remainder())
  await assert.rejects(r.task, /校验失败/)
  assert.equal(r.calls.length, 1)
})
test('a bad cache hit is evicted without publishing bytes or silently fetching a replacement', async () => {
  const r = simulate(
    () => {
      throw Error('unexpected')
    },
    { cached: new Response(Buffer.alloc(content.length)) },
  )
  await assert.rejects(r.task, /校验失败/)
  assert.deepEqual(r.evicted, [base + 'test.bin'])
  assert.equal(r.calls.length, 0)
  assert.equal(r.stored.length, 0)
  const good = simulate(
    () => {
      throw Error('unexpected')
    },
    { cached: new Response(content) },
  )
  assert.deepEqual(Buffer.from(await good.task), content)
  assert.equal(good.calls.length, 0)
  assert.equal(good.stored.length, 0)
})
test('retry transient failures only, bound offline work, respect Retry-After and terminate on cancel', async () => {
  const transient = simulate((n) => (n === 1 ? new Response('', { status: 503 }) : new Response(content)))
  await transient.task
  assert.equal(transient.calls.length, 2)
  for (const [status, headers, total] of [
    [404, {}, 1],
    [503, { 'Retry-After': '60' }, 1],
    [429, {}, 1],
    [503, {}, 3],
  ]) {
    const r = simulate(() => new Response('', { status, headers }))
    await assert.rejects(r.task, /无法加载/)
    assert.equal(r.calls.length, total)
    assert.equal(r.stored.length, 0)
  }
  const controller = new AbortController()
  const cancel = simulate(
    () => {
      controller.abort()
      throw Error('stop')
    },
    { controller },
  )
  await assert.rejects(cancel.task, { name: 'AbortError' })
  assert.equal(cancel.calls.length, 1)
  assert.equal(cancel.stored.length, 0)
})
test('a stalled request times out, reconnects and verifies the recovered asset', async () => {
  const r = simulate(
    (n, { signal }) =>
      n === 1
        ? new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          )
        : new Response(content),
    { idleMs: 50 },
  )
  assert.deepEqual(Buffer.from(await r.task), content)
  assert.equal(r.calls.length, 2)
})
