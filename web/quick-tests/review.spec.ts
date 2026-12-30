import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const url = process.env.CUTPACT_QUICK_URL || 'http://127.0.0.1:18874/'
const portable = url.startsWith('file:')
const file = path.resolve('../examples/yuzu-v1.mp4')
const image = path.resolve('public/showcase/v1/f00126.jpg')
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page) => p.locator('input[aria-label="选择本机素材"]')
const failures: string[] = []
const requests: string[] = []
const wrong: string[] = []
async function go(p: Page) {
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  await expect(p.locator('.qc-home')).toBeVisible({ timeout: 50000 })
}
async function ready(p: Page) {
  // A cold hosted run includes up to 56.8 MB of model transfers. Keep local CI deadlines tight.
  await expect(p.locator('.qc-work, .qc-start [role="alert"]').first()).toBeVisible({
    timeout: url.startsWith('https://') ? 600000 : 120000,
  })
  const error = p.locator('.qc-start [role="alert"]')
  if (await error.count()) throw Error(await error.innerText())
}
async function dl(p: Page, name: RegExp) {
  const file = p.waitForEvent('download')
  await p.getByRole('button', { name }).click()
  return (await file).path()
}
async function axe(p: Page) {
  const result = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}
async function layout(p: Page) {
  for (const width of [320, 375, 480, 625, 768, 890, 1024, 1365]) {
    await p.setViewportSize({ width, height: width < 890 ? 844 : 860 })
    const size = await p.evaluate(() => [
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ])
    expect(size[1], String(width) + 'px').toBeLessThanOrEqual(size[0] + 1)
  }
}
test.beforeEach(async ({ page: p }) => {
  failures.length = requests.length = wrong.length = 0
  p.on('pageerror', (e) => failures.push(e.message))
  p.on('request', (r) => {
    const u = new URL(r.url())
    if (!['http:', 'https:'].includes(u.protocol)) return
    requests.push(u.pathname)
    const local = new URL(url)
    if (
      portable ||
      u.origin !== local.origin ||
      r.method() !== 'GET' ||
      !!u.search ||
      !!r.postData() ||
      !/^(?:$|index\.html|assets\/[\w.-]+|engine\/[\w.-]+|mark\.svg|showcase\/v[123]\/(?:f\d+\.jpg|proxy\.mp4))$/.test(
        u.pathname.slice(local.pathname.length),
      )
    )
      wrong.push(r.method() + ' ' + u.pathname)
  })
  await go(p)
})
test.afterEach(async () => {
  expect(wrong).toEqual([])
  expect(failures).toEqual([])
})

test('entry, mobile widths, replay, accessible setup and cancellation', async ({ page: p }) => {
  await layout(p)
  if (!portable) await axe(p)
  expect(requests.some((x) => x.includes('/engine/'))).toBeFalsy()
  await btn(p, '回听原声').click()
  await expect(btn(p, '停止播放')).toBeVisible()
  await btn(p, '停止播放').click()
  await p.locator('.qc-slides button').nth(1).click()
  await expect(p.locator('.qc-card')).toContainText('全网最低')
  await p.locator('.qc-slides button').nth(2).click()
  await expect(p.locator('.qc-card')).toContainText('探索更多')
  await btn(p, '用样片试试').click()
  await expect(p.locator('.qc-setting')).toBeVisible()
  await layout(p)
  if (!portable) await axe(p)
  await p.getByLabel('约定到手价', { exact: false }).fill('0.999')
  await expect(btn(p, '开始本机检查')).toBeDisabled()
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await btn(p, '开始本机检查').click()
  await btn(p, '取消检查').click()
  await expect(btn(p, '开始本机检查')).toBeEnabled()
  await expect(p.locator('.qc-field input').first()).toHaveValue('39')
  await btn(p, '重新选择').click()
  await expect(p.locator('.qc-home')).toBeVisible()
})

test('browser reads a selected video, permits manual review and exports safe deliverables', async ({
  page: p,
}, info) => {
  const hidden = 'CLIENT-DO-NOT-LOG-ME'
  await field(p).setInputFiles({
    name: hidden + '.mp4',
    mimeType: 'video/mp4',
    buffer: await fs.readFile(file),
  })
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await p.getByLabel('片头 3 秒须出现').fill('青柚')
  await p.getByLabel('片尾 3 秒须出现').fill('立即选购')
  await p.getByLabel('画面、口播和字幕避用词').fill('全网最低')
  await btn(p, '开始本机检查').click()
  await ready(p)
  const top = p.locator('.qc-check-top')
  await expect(top.filter({ hasText: '画面 59 元，口播 39 元' })).toHaveCount(1)
  await expect(top.filter({ hasText: '全网最低' })).toHaveCount(1)
  await expect(p.locator('.qc-check.attention')).toHaveCount(2)
  await expect(p.locator('.qc-box')).toBeVisible()
  await layout(p)
  if (!portable) await axe(p)
  await p.locator('.qc-proofs button').filter({ hasText: '三十九元' }).first().click()
  await expect(btn(p, '暂停')).toBeVisible()
  await btn(p, '暂停').click()
  const video = p.locator('.qc-canvas video')
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 7.31
  })
  await p.waitForFunction(() => Math.abs(document.querySelector('video')!.currentTime - 7.31) < 0.02)
  await btn(p, '补查当前画面').click()
  await expect(p.locator('.qc-film button')).toHaveCount(15, { timeout: 45000 })
  await btn(p, '查找原文').click()
  await p.getByRole('searchbox').fill('全网最低')
  await expect(p.locator('.qc-search-list button').first()).toBeVisible()
  await p.locator('.qc-search-list button').first().click()
  await expect(p.locator('.qc-box')).toBeVisible()
  await btn(p, '请修改').click()
  await p.waitForFunction(() => !(document.querySelector('.qc-canvas video') as HTMLVideoElement).seeking)
  const notedAt = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await btn(p, '给画面加批注').click()
  await p.locator('.qc-pin-target').click({ position: { x: 35, y: 66 } })
  await p.getByLabel('给剪辑师的批注').fill('请挪开右侧的贴片')
  await btn(p, '保存批注').click()
  await expect(p.locator('.qc-pin-jump')).toContainText('请挪开右侧的贴片')
  const note = '请统一价格 <img src=x onerror=alert(1)>'
  await p.getByLabel('复核意见').fill(note)
  await btn(p, '导出清单').click()
  const report = await dl(p, /下载复核报告/)
  const body = await fs.readFile(report, 'utf8')
  expect(body).not.toContain(hidden)
  expect(body).toContain('data:image/jpeg')
  expect(body).toContain('&lt;img src=x')
  expect(body).not.toContain('<img src=x')
  const page2 = await p.context().newPage()
  await page2.goto(
    pathToFileURL(
      await (async () => {
        const target = info.outputPath('report.html')
        await fs.copyFile(report, target)
        return target
      })(),
    ).href,
  )
  await expect(page2.locator('article')).toHaveCount(5)
  await expect(page2.locator('.point i')).toHaveCount(1)
  await expect(page2.locator('body')).toContainText('请挪开右侧的贴片')
  expect(
    await page2
      .locator('img')
      .first()
      .evaluate((i: HTMLImageElement) => i.naturalWidth),
  ).toBeGreaterThan(100)
  await page2.close()
  await p.getByRole('checkbox', { name: /缩略图/ }).uncheck()
  expect(await fs.readFile(await dl(p, /下载复核报告/), 'utf8')).not.toContain('data:image/jpeg')
  const raw = await fs.readFile(await dl(p, /检查数据/), 'utf8')
  expect(raw).not.toContain(hidden)
  const json = JSON.parse(raw)
  expect(json.schema).toBe('cutpact.browser/1')
  expect(json.marks.price.note).toBe(note)
  expect(json.annotations[0].text).toBe('请挪开右侧的贴片')
  expect(json.annotations[0].point).toHaveLength(2)
  expect(json.annotations[0].at).toBeCloseTo(notedAt, 2)
  expect(raw).not.toContain('base64')
  expect(json.frames.some((f: { reason: string }) => f.reason === '手动补查')).toBeTruthy()
  const srt = await fs.readFile(await dl(p, /剪辑标记/), 'utf8')
  expect(srt).toContain('全网最低')
  expect(srt).toContain('请统一价格')
  expect(srt).toContain('请挪开右侧的贴片')
  const ticket = await fs.readFile(await dl(p, /保存下次复查单/), 'utf8')
  expect(ticket).not.toContain('请挪开右侧的贴片')
  expect(ticket).not.toContain('base64')
  expect(srt).not.toContain('<img')
  await btn(p, '关闭').click()
  expect(requests.join(' ')).not.toContain(hidden)
  const browserData = await p.evaluate(async () => {
    const urls = []
    if (location.protocol !== 'file:')
      for (const cache of await caches.keys()) {
        if (cache.startsWith('cutpact-'))
          for (const r of await (await caches.open(cache)).keys()) urls.push(r.url)
      }
    return [JSON.stringify(localStorage), JSON.stringify(sessionStorage), urls.join(' ')]
  })
  expect(browserData.join(' ')).not.toContain(hidden)
  expect(browserData.join(' ')).not.toContain('请统一价格')
  expect(browserData.join(' ')).not.toContain('请挪开右侧的贴片')
  await btn(p, '结束本次检查').click()
  await btn(p, '结束并清除').click()
  await expect(p.locator('.qc-home')).toBeVisible()
})

test('new cut changes a previous decision, then the ending is restored', async ({ page: p }) => {
  // Three full passes (including a cold first use) share this test's wall clock.
  test.setTimeout(url.startsWith('https://') ? 1000000 : 430000)
  await btn(p, '用样片试试').click()
  await btn(p, '开始本机检查').click()
  await ready(p)
  await expect(p.locator('.qc-check.attention')).toHaveCount(2)
  await btn(p, '用样片 V2 复查').click()
  await expect(p.locator('.qc-fields input').first()).toBeDisabled()
  await btn(p, '对比检查').click()
  await ready(p)
  await expect(p.locator('.qc-changes')).toContainText('2 项不再提示，新增 1 项')
  await expect(p.locator('.qc-check.review')).toContainText('片尾 3 秒未读到')
  await btn(p, '用样片 V3 复查').click()
  await btn(p, '对比检查').click()
  await ready(p)
  await expect(p.locator('.qc-changes')).toContainText('1 项不再提示，新增 0 项')
  await expect(p.locator('.qc-check.observed')).toHaveCount(4)
  await expect(p.locator('.qc-check.attention')).toHaveCount(0)
})

test('unsupported media, caption errors, cover analysis without voice or API calls', async ({ page: p }) => {
  await field(p).setInputFiles({
    name: 'malformed.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('not video'),
  })
  await expect(p.getByRole('alert')).toContainText('仅支持')
  await field(p).setInputFiles(file)
  await p.locator('input[aria-label="导入字幕文件"]').setInputFiles({
    name: 'bad.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:01,000 --> 00:09:02,010\n坏时间轴'),
  })
  await expect(p.getByRole('alert')).toContainText('超出视频时长')
  await expect(btn(p, '开始本机检查')).toBeDisabled()
  await btn(p, '移除字幕').click()
  await btn(p, '重新选择').click()
  await field(p).setInputFiles(image)
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await btn(p, '开始本机检查').click()
  await ready(p)
  await expect(p.locator('.qc-check.attention')).toContainText('画面 59 元，约定 39 元')
  expect(requests.some((x) => x.includes('voice-zh'))).toBeFalsy()
  await btn(p, '导出清单').click()
  await expect(p.getByText('剪辑标记 · SRT')).toHaveCount(0)
  await btn(p, '关闭').click()
  if (!portable) {
    await btn(p, '本机处理说明').click()
    await expect(p.getByRole('dialog')).toContainText('画面已就绪')
    await btn(p, '清理模型缓存').click()
    await expect(p.getByRole('dialog')).toContainText('画面未就绪')
  }
})
test('a fresh page can reuse a local handoff with no name, notes or prior visuals', async ({ page: p }) => {
  await field(p).setInputFiles(image)
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await btn(p, '开始本机检查').click()
  await ready(p)
  await btn(p, '请修改').click()
  await p.getByLabel('复核意见').fill('敏感意见不得进入复查单')
  await btn(p, '导出清单').click()
  const ticket = await fs.readFile(await dl(p, /保存下次复查单/))
  expect(ticket.toString()).not.toContain('敏感意见')
  expect(ticket.toString()).not.toContain('59元')
  await btn(p, '关闭').click()
  await btn(p, '结束本次检查').click()
  await btn(p, '结束并清除').click()
  await p.reload()
  await field(p).setInputFiles(image)
  const input = p.locator('input[aria-label="从本机导入复查单"]')
  await input.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(p.getByRole('alert')).toContainText('无法载入')
  await input.setInputFiles({ name: 'previous-recheck.json', mimeType: 'application/json', buffer: ticket })
  await expect(p.getByRole('dialog')).toContainText('对比第 1 版')
  await btn(p, '沿用要求').click()
  await expect(p.locator('.qc-fields input').first()).toBeDisabled()
  await btn(p, '对比检查').click()
  await ready(p)
  await expect(p.locator('.qc-changes')).toContainText('上次人工要求修改')
  await expect(p.locator('.qc-changes')).toContainText('导入的复查单')
  await expect(p.getByLabel('复核意见')).toHaveValue('')
})
test('a pasted brief must be confirmed and cannot silently turn advice into a rule', async ({ page: p }) => {
  await field(p).setInputFiles(file)
  await btn(p, '粘贴商单').click()
  await btn(p, '试用示例商单').click()
  await btn(p, '整理并核对').click()
  await expect(p.locator('.qc-draft .manual')).toHaveCount(1)
  await expect(p.getByRole('dialog')).toContainText('1 条保留给人工核对')
  await btn(p, '应用 4 条').click()
  await expect(p.getByLabel('约定到手价', { exact: false })).toHaveValue('39')
  await expect(p.getByLabel('片尾 3 秒须出现')).toHaveValue('立即选购')
  expect(requests.some((x) => x.includes('/engine/'))).toBeFalsy()
})

test('pasting a grouped amount never applies a membership offer or a malformed fragment', async ({
  page: p,
}) => {
  await field(p).setInputFiles(image)
  await btn(p, '粘贴商单').click()
  await p.getByLabel('商单原文').fill('实付 ￥1,299.90。\n会员专享到手价 29 元。\n实付 12,34 元。')
  await btn(p, '整理并核对').click()
  const panel = p.getByRole('dialog')
  await expect(panel).toContainText('约定价 · 1299.9')
  await expect(panel).toContainText('会员、首购或购买资格')
  await expect(p.locator('.qc-draft .manual')).toHaveCount(2)
  await btn(p, '应用 1 条').click()
  await expect(p.getByLabel('约定到手价', { exact: false })).toHaveValue('1299.9')
  expect(requests.some((x) => x.includes('/engine/'))).toBeFalsy()
})

test('optional sequential decode scans the 288 displayed samples and preserves the OCR budget', async ({
  page: p,
}) => {
  await btn(p, '用样片试试').click()
  await p.getByRole('checkbox', { name: /逐帧寻找贴片/ }).check()
  await p.getByRole('checkbox', { name: /识别普通话口播/ }).uncheck()
  await btn(p, '开始本机检查').click()
  await ready(p)
  await expect(p.locator('.qc-check.attention')).toHaveCount(2)
  await p.locator('.qc-audit summary').click()
  await expect(p.locator('.qc-audit')).toContainText('已按时间戳逐帧浏览变化')
  await expect(p.locator('.qc-audit')).toContainText('288 个候选时刻')
  await expect(p.locator('.qc-film button')).toHaveCount(14)
  expect(requests.some((x) => x.includes('voice-zh'))).toBeFalsy()
})
test('a corrupted model is rejected before OCR, then a clean retry and warm-cache run work', async ({
  page: p,
}) => {
  test.skip(portable, 'The standalone file has no network model requests.')
  const path = '**/engine/rec-v4.bin'
  let attempts = 0
  await p.context().route(path, async (route) => {
    attempts++
    await route.fulfill({
      status: 200,
      contentType: 'application/octet-stream',
      body: Buffer.from('invalid checkpoint'),
    })
  })
  await field(p).setInputFiles(image)
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await btn(p, '开始本机检查').click()
  await expect(p.getByRole('alert')).toContainText('校验失败', { timeout: 65000 })
  await expect(p.locator('.qc-work')).toHaveCount(0)
  expect(attempts).toBe(1)
  await p.context().unroute(path)
  await btn(p, '重试本机检查').click()
  await ready(p)
  await expect(p.locator('.qc-check.attention')).toContainText('59 元')
  await btn(p, '检查设置').click()
  const unexpected: string[] = []
  await p.context().route('**/engine/**', async (r) => {
    unexpected.push(r.request().url())
    await r.abort()
  })
  await btn(p, '开始本机检查').click()
  await ready(p)
  expect(unexpected).toEqual([])
})

test('signed-off text remains a review aid when speech weights are unavailable', async ({ page: p }) => {
  test.skip(portable, 'The portable voice model is embedded.')
  await p.context().route('**/engine/voice-zh-q8.bin', (r) => r.fulfill({ status: 503, body: '' }))
  await field(p).setInputFiles(file)
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  const srt = '1\n00:00:04,150 --> 00:00:06,460\n六罐装，三十九元。\n'
  await p
    .locator('input[aria-label="导入字幕文件"]')
    .setInputFiles({ name: 'review.srt', mimeType: 'text/plain', buffer: Buffer.from(srt) })
  await expect(p.locator('.qc-subtitle')).toContainText('已读入 1 条')
  await btn(p, '开始本机检查').click()
  await ready(p)
  await expect(p.locator('.qc-warnings')).toContainText('口播未核对')
  await expect(p.locator('.qc-check-top').first()).toContainText('画面 59 元，字幕 39 元')
  await expect(p.locator('.qc-heading')).toContainText('0 段口播 · 1 条字幕')
  await btn(p, '导出清单').click()
  const report = await fs.readFile(await dl(p, /下载复核报告/), 'utf8')
  expect(report).toContain('口播未核对')
  expect(report).toContain('字幕 39 元')
})

test('a disabling signal for WebCodecs triggers an explicit fallback, not an invented dense result', async ({
  page: p,
}) => {
  test.skip(portable, 'The online build loads the optional decoder in a separate chunk.')
  await p.context().route('**/assets/sequential-*.js', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: 'export async function sequential(){throw Error("unavailable")}',
    }),
  )
  await field(p).setInputFiles(file)
  await p.getByRole('checkbox', { name: /逐帧寻找贴片/ }).check()
  await p.getByRole('checkbox', { name: /识别普通话口播/ }).uncheck()
  await btn(p, '开始本机检查').click()
  await ready(p)
  await expect(p.locator('.qc-warnings')).toContainText('已改用较密的时间点抽查')
  await p.locator('.qc-audit summary').click()
  await expect(p.locator('.qc-audit')).toContainText('已退回密集时间点扫描')
  await expect(p.locator('.qc-audit')).not.toContainText('已按时间戳逐帧浏览变化')
})
test('a cover accepts a keyboard pin and mobile edits, without attaching it to automatic checks', async ({
  page: p,
}) => {
  await field(p).setInputFiles(image)
  await p.getByLabel('约定到手价', { exact: false }).fill('59')
  await btn(p, '开始本机检查').click()
  await ready(p)
  const before = await p.locator('.qc-check-top').allInnerTexts()
  await btn(p, '给画面加批注').click()
  const dialog = p.getByRole('dialog')
  await expect(dialog).toContainText('封面')
  await expect(btn(p, '保存批注')).toBeDisabled()
  const target = btn(p, '点选画面位置，方向键可微调')
  await target.press('Enter')
  await target.press('ArrowLeft')
  await target.press('ArrowDown')
  await expect(dialog).toContainText('横向 49% · 纵向 51%')
  await p.getByLabel('给剪辑师的批注').fill('把片名字号放大一档')
  if (!portable) await axe(p)
  await btn(p, '保存批注').click()
  await expect(p.locator('.qc-pin-jump')).toHaveCount(1)
  await layout(p)
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.qc-pin-jump').click()
  await btn(p, '清除位置').click()
  await p.getByLabel('给剪辑师的批注').fill('这段修改应该被放弃')
  await p.keyboard.press('Escape')
  await btn(p, '放弃修改').click()
  await expect(p.locator('.qc-pin-jump')).toContainText('把片名字号放大一档')
  await p.locator('.qc-pin-jump').click()
  await expect(dialog).toContainText('横向 49% · 纵向 51%')
  await btn(p, '删除').click()
  await btn(p, '确认删除').click()
  await expect(p.locator('.qc-pin-jump')).toHaveCount(0)
  expect(await p.locator('.qc-check-top').allInnerTexts()).toEqual(before)
})
test('resume a private local file after reload and reject a different cover before any OCR', async ({
  page: p,
}) => {
  const original = await fs.readFile(image)
  await field(p).setInputFiles({ name: 'private-cover.jpg', mimeType: 'image/jpeg', buffer: original })
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await btn(p, '开始本机检查').click()
  await ready(p)
  await btn(p, '请修改').click()
  await p.getByLabel('复核意见').fill('原片第 1 版待改')
  await btn(p, '给画面加批注').click()
  await btn(p, '点选画面位置，方向键可微调').press('Enter')
  await p.getByLabel('给剪辑师的批注').fill('不要裁掉柚子')
  await btn(p, '保存批注').click()
  await btn(p, '导出清单').click()
  const pathToWork = await dl(p, /保存本版草稿/)
  const contents = await fs.readFile(pathToWork, 'utf8')
  expect(contents).not.toContain('private-cover.jpg')
  expect(contents).not.toContain('data:image/')
  expect(contents).not.toContain('到手价59元')
  expect(contents).toContain('不要裁掉柚子')
  expect(JSON.parse(contents).source.sha256).toMatch(/^[a-f0-9]{64}$/)
  const second = await p.context().newPage()
  await go(second)
  const setDraft = async () =>
    second.getByLabel('从本机打开工作草稿').setInputFiles({
      name: 'CutPact-V1-work.json',
      mimeType: 'application/json',
      buffer: Buffer.from(contents),
    })
  const different = path.resolve('public/showcase/v1/f00181.jpg')
  await field(second).setInputFiles({
    name: 'private-cover.jpg',
    mimeType: 'image/jpeg',
    buffer: await fs.readFile(different),
  })
  await setDraft()
  await expect(second.getByText(/素材与草稿不匹配/)).toBeVisible()
  await btn(second, '重新选择').click()
  await field(second).setInputFiles({ name: 'renamed.jpg', mimeType: 'image/jpeg', buffer: original })
  await setDraft()
  await expect(second.getByRole('dialog')).toContainText('1 条批注')
  await btn(second, '使用这份草稿').click()
  await btn(second, '重新识别并恢复').click()
  await ready(second)
  await expect(second.locator('.qc-check-top').first()).toContainText('请修改')
  await expect(second.getByLabel('复核意见')).toHaveValue('原片第 1 版待改')
  await expect(second.locator('.qc-pin-jump')).toContainText('不要裁掉柚子')
  await expect(second.locator('.qc-warnings')).toContainText('已重新识别')
  await second.locator('.qc-pin-jump').click()
  await expect(second.locator('.qc-pin-target img')).toHaveAttribute('src', /^data:image\/jpeg/)
  await expect(second.locator('.qc-pin-help')).toContainText('横向 50%')
  await second.close()
})

test('fixed price cards use real OCR and retain the adjacent qualifier in the exported evidence', async ({
  page: p,
}) => {
  test.setTimeout(url.startsWith('https:') ? 760000 : 350000)
  const cards = [
    ['one', '39', 'observed', '画面 39 元'],
    ['group', '1299.90', 'observed', '画面 1299.9 元'],
    ['split', '39', 'review', '会员'],
    ['postage', '39', 'review', '运费'],
    ['range', '39', 'review', '范围'],
    ['real-mismatch', '39', 'attention', '画面 59 元'],
  ]
  for (const [index, [name, expected, state, hint]] of cards.entries()) {
    if (index) await go(p)
    await field(p).setInputFiles(path.resolve('../research/price-cards/' + name + '.png'))
    await p.getByLabel('约定到手价', { exact: false }).fill(expected)
    await btn(p, '开始本机检查').click()
    await ready(p)
    const result = p.locator('.qc-check').first()
    await expect(result, name).toHaveClass(new RegExp('\\b' + state + '\\b'))
    await expect(result, name).toContainText(hint)
    if (name === 'split') {
      await btn(p, '导出清单').click()
      const data = JSON.parse(await fs.readFile(await dl(p, /检查数据/), 'utf8'))
      const price = data.checks.find((v: { id: string }) => v.id === 'price')
      expect(price.proof.map((v: { text: string }) => v.text.replace(/\s/g, '')).sort()).toEqual(
        ['会员专享', '到手价29元'].sort(),
      )
      expect(price.proof.every((v: { box: number[] }) => v.box.length === 4)).toBe(true)
    }
  }
})
