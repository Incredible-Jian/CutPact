/* Run after generating a viewer with scripts.webflash_viewer. Also accepts the hosted URL. */
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const site = process.argv[2]
if (!site) throw Error('Give a generated index.html or its https:// address')
const url = /^https?:/.test(site) ? site : pathToFileURL(path.resolve(site)).href
const isFile = url.startsWith('file:')
async function run() {
  const browser = await chromium.launch({ channel: process.env.CUTPACT_CHROME || 'chrome', headless: true })
  try {
    const ctx = await browser.newContext({
      locale: 'zh-CN',
      offline: isFile,
      viewport: { width: 1365, height: 920 },
    })
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text().slice(0, 180))
    })
    p.on('request', (r) => {
      if (!r.url().startsWith(new URL('.', url).href) || r.method() !== 'GET')
        errors.push('unexpected request ' + r.method() + ' ' + r.url().slice(0, 80))
    })
    p.setDefaultTimeout(35000)
    await p.goto(url + '#027', { waitUntil: 'domcontentloaded', timeout: 90000 })
    const txt = (sel) => p.locator(sel).innerText()
    await p.locator('#tracks .times button').first().waitFor()
    const ready = async (id, frame) =>
      p.waitForFunction(
        ([n, f]) => {
          const v = document.getElementById('clip')
          return (
            v.currentSrc.endsWith(n + '.mp4') &&
            !v.seeking &&
            v.readyState >= 2 &&
            (f === null || Math.abs(v.currentTime * 24 - (f + 0.5)) < 0.03)
          )
        },
        [id, frame],
        { timeout: 60000 },
      )
    await ready('027', 70)
    assert.equal(await p.locator('#case option').count(), 72)
    assert.equal(await p.locator('#tracks .times button').count(), 20)
    assert.match(await txt('#frame'), /F070/)
    assert.match(await txt('#num2'), /34 \/ 48/)
    assert.match(await txt('#tracks'), /售价29元/)
    for (const [width, height] of [
      [1440, 1000],
      [1060, 811],
      [890, 780],
      [785, 780],
      [650, 801],
      [390, 844],
      [320, 770],
    ]) {
      await p.setViewportSize({ width, height })
      const bounds = await p.evaluate(() => [
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
      ])
      assert.ok(bounds[1] <= bounds[0] + 1, 'layout ' + bounds)
      if (process.env.CUTPACT_SCREENSHOTS && [1440, 390].includes(width))
        await p.screenshot({
          path: path.resolve(process.env.CUTPACT_SCREENSHOTS, 'evidence-' + width + '.png'),
          fullPage: true,
        })
    }
    await p.setViewportSize({ width: 1320, height: 880 })
    await p.locator('#previous').click()
    await ready('027', 69)
    await p.locator('#next').click()
    await ready('027', 70)
    await p.locator('#play').click()
    await p.waitForFunction(() => !document.querySelector('video').paused)
    await p.locator('#play').click()
    await p.locator('[data-key=loss]').click()
    await ready('002', 30)
    assert.equal(await p.locator('#case option').count(), 2)
    assert.match(await txt('#title'), /普通抽查/)
    await p.locator('#forward').click()
    await ready('023', 148)
    await p.locator('#back').click()
    await ready('002', 30)
    await p.locator('.times button').first().click()
    assert.match(await txt('#locator'), /0.083/)
    await p.locator('#jump').click()
    await ready('002', 30)
    for (const [key, count] of [
      ['both', 25],
      ['miss', 12],
      ['control', 24],
      ['gain', 9],
      ['all', 72],
    ]) {
      await p.locator('[data-key=' + key + ']').click()
      assert.equal(await p.locator('#case option').count(), count)
    }
    await p.locator('#case').selectOption('27')
    await ready('027', 70)
    assert.equal(new URL(p.url()).hash, '#027')
    if (isFile && process.env.CUTPACT_TEST_EVERY_CLIP) {
      for (let i = 0; i < 72; i++) {
        await p.locator('#case').selectOption(String(i))
        await ready(String(i).padStart(3, '0'), null)
        assert.ok(
          await p
            .locator('video')
            .evaluate((v) => v.videoWidth === 360 && v.videoHeight === 640 && v.duration === 8),
        )
      }
    }
    if (!isFile) {
      const a = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
      assert.deepEqual(
        a.violations.map((x) => [x.id, x.nodes.slice(0, 4).map((n) => n.target)]),
        [],
      )
    }
    assert.deepEqual(errors, [])
    console.log(
      'Verified the two-arm viewer, per-frame seeks, filters, counterexamples, navigation and responsive layout.',
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
