/* Exercise actual fetch stream failure and Range recovery against a disposable loopback server.
 * No video or file name may appear on the wire, even when reconnecting.
 */
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const { chromium } = require('playwright')
const { once } = require('node:events')

const root = path.join(__dirname, 'showcase-dist')
const known = new Map()
for (const folder of ['assets', 'engine', 'showcase/v1', '']) {
  for (const file of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    if (!file.isFile()) continue
    const name = path.posix.join('/', folder, file.name)
    known.set(name, path.join(root, name))
  }
}
known.set('/', known.get('/index.html'))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}
const target = '/engine/rec-v4.bin'
const cut = 524288
async function run() {
  const ranges = [],
    unexpected = [],
    errors = []
  let broken = false
  const server = http.createServer((req, res) => {
    const file = known.get(req.url)
    if (req.method !== 'GET' || !file || req.headers['content-length'] || req.headers['transfer-encoding']) {
      if (req.url !== '/favicon.ico') unexpected.push(req.method + ' ' + req.url)
      res.writeHead(404).end()
      return
    }
    const size = fs.statSync(file).size
    const headers = {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Content-Length': size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    }
    let start = 0
    if (req.url === target) {
      ranges.push(req.headers.range || 'initial')
      if (!broken) {
        broken = true
        res.writeHead(200, headers)
        const data = fs.readFileSync(file).subarray(0, cut)
        res.write(data, () => setTimeout(() => res.destroy(), 250))
        return
      }
      const match = /^bytes=(\d+)-$/.exec(req.headers.range || '')
      if (!match || Number(match[1]) !== cut) {
        res.writeHead(416).end()
        return
      }
      start = Number(match[1])
      headers['Content-Range'] = 'bytes ' + start + '-' + (size - 1) + '/' + size
      headers['Content-Length'] = size - start
    }
    res.writeHead(start ? 206 : 200, headers)
    const input = fs.createReadStream(file, { start })
    res.on('close', () => input.destroy())
    input.pipe(res)
  })
  let browser
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port + '/'
    browser = await chromium.launch({ channel: process.env.CUTPACT_CHROME || 'chrome', headless: true })
    const p = await browser.newPage({ locale: 'zh-CN' })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(120000)
    await p.goto(url)
    await p.locator('input[aria-label="选择本机素材"]').setInputFiles({
      name: 'PRIVATE-CUSTOMER-COVER.jpg',
      mimeType: 'image/jpeg',
      buffer: fs.readFileSync(path.join(root, 'showcase/v1/f00126.jpg')),
    })
    await p.getByLabel('约定到手价', { exact: false }).fill('39')
    await p.getByRole('button', { name: '开始本机检查', exact: true }).click()
    await p.locator('.qc-work, .qc-start [role=alert]').first().waitFor()
    assert.match(await p.locator('main').innerText(), /59 元/)
    assert.deepEqual(ranges, ['initial', 'bytes=' + cut + '-'])
    await p.getByRole('button', { name: '检查设置', exact: true }).click()
    await p.getByRole('button', { name: '开始本机检查', exact: true }).click()
    await p.locator('.qc-work').waitFor()
    assert.match(await p.locator('main').innerText(), /59 元/)
    assert.deepEqual(ranges, ['initial', 'bytes=' + cut + '-'])
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS: dropped after ' + cut + ' bytes, resumed with 206, read 59, and reused the verified cache.',
    )
  } finally {
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
