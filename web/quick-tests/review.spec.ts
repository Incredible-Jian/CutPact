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
  await expect(p.locator('.qc-work, .qc-start [role="alert"]').first()).toBeVisible({ timeout: 120000 })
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
  await expect(page2.locator('article')).toHaveCount(4)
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
  expect(json.frames.some((f: { reason: string }) => f.reason === '手动补查')).toBeTruthy()
  const srt = await fs.readFile(await dl(p, /剪辑标记/), 'utf8')
  expect(srt).toContain('全网最低')
  expect(srt).toContain('请统一价格')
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
  await btn(p, '结束本次检查').click()
  await btn(p, '结束并清除').click()
  await expect(p.locator('.qc-home')).toBeVisible()
})

test('new cut changes a previous decision, then the ending is restored', async ({ page: p }) => {
  test.setTimeout(280000)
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
