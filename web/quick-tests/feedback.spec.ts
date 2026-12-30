import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs/promises'
import { makeSheet } from '../src/quick/exchange'
import path from 'node:path'

const root = process.env.CUTPACT_QUICK_URL || 'http://127.0.0.1:18874/'
const portable = root.startsWith('file:')
const light = process.env.CUTPACT_REPLY_ONLY === '1'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const packet = (text: string, name = 'check.json') => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(text),
})
const save = async (p: Page, name: RegExp) => {
  const start = p.waitForEvent('download')
  await p.getByRole('button', { name }).click()
  const d = await start
  return { filename: d.suggestedFilename(), text: await fs.readFile(await d.path(), 'utf8') }
}
async function check(p: Page, id: string) {
  for (const width of [320, 390, 680, 820, 900, 1024, 1365]) {
    await p.setViewportSize({ width, height: width < 770 ? 844 : 900 })
    const [w, x] = await p.evaluate(() => [
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ])
    expect(x, id + ' ' + width).toBeLessThanOrEqual(w + 1)
    const dir = process.env.CUTPACT_FEEDBACK_SHOTS
    if (dir && (width === 1365 || width === 390)) {
      await fs.mkdir(dir, { recursive: true })
      await p.screenshot({ path: path.join(dir, id + '-' + width + '.png'), fullPage: true })
    }
  }
  if (!portable) {
    const a = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(a.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  }
}
function watch(p: Page) {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => {
    const u = new URL(req.url())
    if (!['http:', 'https:'].includes(u.protocol)) return
    const base = new URL(root)
    if (
      portable ||
      req.method() !== 'GET' ||
      req.postData() ||
      u.search ||
      u.origin !== base.origin ||
      !/^(?:$|index\.html|assets\/[\w.-]+|mark\.svg|showcase\/v1\/(?:f00126|f00181)\.jpg)$/.test(
        u.pathname.slice(base.pathname.length),
      )
    )
      errors.push(req.method() + ' ' + u.pathname)
  })
  return errors
}
test('customer review works without models, keeps dissent visible and rejects mixed request files', async ({
  page: p,
}) => {
  const errors = watch(p)
  await p.goto(root + '#feedback', { waitUntil: 'domcontentloaded' })
  await expect(p.locator('.cp-start')).toBeVisible({ timeout: 50000 })
  await check(p, 'landing')
  await btn(p, '试用示例单').click()
  await expect(p.locator('.cp-item')).toHaveCount(2, { timeout: 30000 })
  await expect(p.locator('.cp-item img')).toHaveCount(2)
  await check(p, 'respond')
  const original = await save(p, /下载本单原件/)
  expect(original.filename).toMatch(/-request\.json$/)
  const token = JSON.parse(original.text).ref
  await btn(p, '下载我的回复').click()
  await expect(p.getByRole('alert')).toContainText('至少回复一项')
  await p.getByLabel('复核人代号').fill('审片甲')
  await p.getByLabel('第 1 项补充说明').fill('请按商单改价。')
  await btn(p, '下载我的回复').click()
  await expect(p.getByRole('alert')).toContainText('还没选择意见')
  await p.locator('.cp-item').first().getByRole('button', { name: '请修改' }).click()
  await p.locator('.cp-item').nth(1).getByRole('button', { name: '保留现状' }).click()
  const a = await save(p, /下载我的回复/)
  const reply = JSON.parse(a.text)
  expect(reply.ref).toBe(token)
  expect(a.filename).toMatch(/-reply\.json$/)
  expect(a.text).not.toMatch(/base64|青柚气泡水|画面 59|口播保留/)
  await p.getByLabel('复核人代号').fill('审片乙')
  await p.locator('.cp-item').first().getByRole('button', { name: '保留现状' }).click()
  await p.getByLabel('第 1 项补充说明').fill('版本不同？<b>请确认</b>')
  const b = await save(p, /下载我的回复/)
  expect(a.filename).not.toEqual(b.filename)
  expect(a.filename + b.filename).not.toMatch(/审片甲|审片乙/)
  await btn(p, '汇总回复').click()
  await btn(p, '载入两份示例回复').click()
  await expect(p.locator('.cp-state.talk')).toHaveCount(1)
  await expect(p.locator('.cp-state.change')).toHaveCount(1)
  await check(p, 'summary')
  await btn(p, '换一份核对单').click()
  await btn(p, '离开并清除').click()
  const input = p.getByLabel('选择核对单文件')
  await input.setInputFiles(packet(a.text))
  await expect(p.getByRole('alert')).toContainText('先打开原始核对单')
  await input.setInputFiles(packet(original.text))
  await expect(p.locator('.cp-item')).toHaveCount(2)
  await btn(p, '汇总回复').click()
  const files = p.getByLabel('选择回复文件')
  await files.setInputFiles([
    packet(a.text, 'a.json'),
    packet(JSON.stringify({ ...reply, ref: 'a'.repeat(64) }), 'x.json'),
  ])
  await expect(p.getByRole('alert')).toContainText('不匹配')
  await expect(p.getByRole('alert')).toContainText('第 2 个文件')
  await expect(p.locator('.cp-people>div')).toHaveCount(0)
  await files.setInputFiles([packet(a.text, 'a.json'), packet(b.text, 'b.json')])
  await expect(p.locator('.cp-people>div')).toHaveCount(2)
  await expect(p.locator('.cp-state.talk')).toHaveCount(1)
  await expect(p.locator('.cp-state.keep')).toHaveCount(1)
  await expect(p.locator('.cp-answers').first()).toContainText('<b>请确认</b>')
  await expect(p.locator('.cp-answers p b')).toHaveCount(0)
  await files.setInputFiles(packet(a.text))
  await expect(p.getByRole('alert')).toContainText('代号已存在')
  const summary = await save(p, /下载意见汇总/)
  expect(summary.text).toContain('审片乙')
  expect(summary.text).toContain('未经身份核验')
  expect(summary.text).toContain('只统计已导入的 2 份回复')
  const srt = await save(p, /剪辑参考轨/)
  expect(srt.text).toContain('需讨论 #1')
  expect(srt.text).not.toContain('<b>')
  expect(srt.text).not.toContain('全网最低')
  await btn(p, '移除 审片乙 的回复').click()
  await btn(p, '确认移除').click()
  await expect(p.locator('.cp-state.change')).toHaveCount(1)
  await btn(p, light ? '核对单首页' : '本机快检').click()
  await btn(p, '离开并清除').click()
  await expect(p.locator(light ? '.cp-start' : '.qc-home')).toBeVisible()
  expect(errors).toEqual([])
})

test('make a client request from a real cover without sharing private comments, optional preview is bounded', async ({
  page: p,
}) => {
  await p.goto(root, { waitUntil: 'domcontentloaded' })
  await p.locator('input[aria-label="选择本机素材"]').setInputFiles({
    name: 'sensitive-cover.jpg',
    mimeType: 'image/jpeg',
    buffer: await fs.readFile(path.resolve('public/showcase/v1/f00126.jpg')),
  })
  await p.getByLabel('约定到手价', { exact: false }).fill('39')
  await btn(p, '开始本机检查').click()
  await expect(p.locator('.qc-work')).toBeVisible({ timeout: root.startsWith('https:') ? 600000 : 120000 })
  await p.locator('.qc-check textarea').first().fill('内部留言-不应共享')
  await btn(p, '导出清单').click()
  await p.getByRole('button', { name: /生成客户核对单/ }).click()
  const modal = p.getByRole('dialog')
  await expect(modal).toContainText('已选 1 / 3 项')
  await expect(modal.locator('.cp-choices input:checked')).toHaveCount(1)
  await check(p, 'invite')
  const first = await save(p, /下载核对单/)
  expect(JSON.parse(first.text).media).toBe('')
  expect(first.text).not.toMatch(
    /sensitive-cover|内部留言|data:image|filename|source_sha|transcript|百分百有效|全网最低/i,
  )
  const again = await save(p, /再次下载同一份/)
  expect(again).toEqual(first)
  await btn(p, '回到审片结果').click()
  await btn(p, '导出清单').click()
  await p.getByRole('button', { name: /生成客户核对单/ }).click()
  await p.getByLabel('附上选中条目的画面缩略图').check()
  await p.getByLabel('附上我在核对项写的留言').check()
  await p.getByLabel(/附上本单专用校验值/).check()
  const second = await save(p, /下载核对单/)
  expect(JSON.parse(second.text).media).toHaveLength(64)
  expect(JSON.parse(second.text).ref).not.toBe(JSON.parse(first.text).ref)
  expect(second.text).toContain('内部留言-不应共享')
  expect(second.text).toContain('data:image/jpeg;base64,')
  const peer = await p.context().newPage()
  const errors = watch(peer)
  await peer.goto(root + '#feedback')
  await peer.getByLabel('选择核对单文件').setInputFiles(packet(second.text))
  await expect(peer.locator('.cp-item img')).toHaveCount(1)
  await expect(peer.locator('.cp-item')).toContainText('内部留言-不应共享')
  expect(errors).toEqual([])
  await btn(peer, '放大缩略图').click()
  await expect(peer.getByRole('dialog').locator('img')).toHaveCount(1)
  await peer.keyboard.press('Escape')
  await peer.getByLabel('选择送审原件').setInputFiles(path.resolve('public/showcase/v1/f00126.jpg'))
  await btn(peer, '查看本机封面').click()
  await expect(peer.getByRole('dialog').locator('img')).toHaveAttribute('src', /^blob:/)
  await peer.keyboard.press('Escape')
  expect(errors).toEqual([])
  await peer.close()
})

test('private original replay checks file bytes, not names, before seeking and never transfers media', async ({
  page: p,
}) => {
  const errors = watch(p)
  await p.goto(root + '#feedback', { waitUntil: 'domcontentloaded' })
  const data = await fs.readFile(path.resolve('../examples/yuzu-v1.mp4'))
  const other = await fs.readFile(path.resolve('../examples/yuzu-v2.mp4'))
  const s = await makeSheet(
    3,
    12,
    false,
    [{ at: 5.25, heading: '核对价签', context: '请看六罐装的实际标价', guidance: '', image: '', point: null }],
    new Blob([data]),
  )
  await p.getByLabel('选择核对单文件').setInputFiles(packet(JSON.stringify(s)))
  const media = p.getByLabel('选择送审原件')
  await media.setInputFiles({ name: 'original.mp4', mimeType: 'video/mp4', buffer: other })
  await expect(p.getByRole('alert')).toContainText('与送审原件不同')
  await expect(p.locator('video')).toHaveCount(0)
  await expect(btn(p, '回看本机原片')).toHaveCount(0)
  await media.setInputFiles({ name: 'renamed-private-reel.mp4', mimeType: 'video/mp4', buffer: data })
  await expect(p.locator('.cp-origin')).toContainText('文件内容一致')
  await btn(p, '回看本机原片').click()
  const modal = p.getByRole('dialog')
  await expect(modal).toBeVisible()
  await p.waitForFunction(() => {
    const v = document.querySelector('video')
    return !!v && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 5.25) < 0.015
  })
  await btn(p, '回听前后片段').click()
  await p.waitForFunction(() => {
    const v = document.querySelector('video')
    return !!v && !v.paused && v.currentTime >= 4 && v.currentTime < 7.4
  })
  await btn(p, '定位到这一帧').click()
  await p.waitForFunction(() => {
    const v = document.querySelector('video')
    return !!v && !v.seeking && v.paused && Math.abs(v.currentTime - 5.25) < 0.015
  })
  await p.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await btn(p, '移除原件').click()
  await expect(btn(p, '回看本机原片')).toHaveCount(0)
  await expect(p.locator('body')).not.toContainText('renamed-private-reel')
  expect(errors).toEqual([])
})
