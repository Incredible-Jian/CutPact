// Compare the local-only worksheet with the independent Python CLI using real browser downloads.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const root = path.resolve(__dirname, '..')
const sample = fs.readFileSync(path.join(root, 'examples/pilot-fictional.csv'), 'utf8').replace(/\r/g, '')
const py = process.env.CUTPACT_TEST_PYTHON || 'python'
function metrics(filename) {
  return JSON.parse(
    execFileSync(py, ['-m', 'scripts.pilot_metrics', filename], { cwd: root, encoding: 'utf8' }),
  )
}
async function run() {
  const browser = await chromium.launch({ channel: process.env.CUTPACT_CHROME || undefined })
  try {
    const page = await browser.newPage({
      locale: 'zh-CN',
      offline: true,
      acceptDownloads: true,
      viewport: { width: 1360, height: 950 },
    })
    page.setDefaultTimeout(8500)
    const problems = []
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) problems.push(r.url())
    })
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(m.text())
    })
    const go = (id) => page.locator('#' + id).click()
    const show = (id) => page.locator('#' + id).innerText()
    const download = async (loc) => {
      const wait = page.waitForEvent('download')
      await loc.click()
      const item = await wait
      return item.path()
    }
    const load = async (txt) => {
      await page
        .locator('#file')
        .setInputFiles({ name: 'example.csv', mimeType: 'text/csv', buffer: Buffer.from(txt, 'utf8') })
    }
    const checkStats = async (name) => {
      const pyStats = metrics(name)
      const result = await page.evaluate(() => summary)
      for (const [key, source] of Object.entries({
        mean: 'active_saved_mean_s',
        median: 'active_saved_median_s',
        lost: 'new_misses_with_assistance',
        gain: 'new_detections_with_assistance',
      })) {
        assert.ok(Math.abs(result[key] - pyStats[source]) <= 0.0051, key)
      }
      for (const arm of ['manual', 'assisted']) {
        for (const [key, source] of Object.entries({
          recall: 'event_recall',
          precision: 'event_precision',
          active: 'active_median_s',
          elapsed: 'elapsed_median_s',
          fp: 'false_positives',
          tp: 'true_positives',
        })) {
          if (pyStats[arm][source] === null) assert.equal(result[arm][key], null)
          else assert.ok(Math.abs(result[arm][key] - pyStats[arm][source]) <= 0.000051, arm + ' ' + key)
        }
      }
    }
    await page.goto(pathToFileURL(path.join(root, 'examples/pilot-workbench.html')).href)
    assert.ok(await page.locator('#file').isHidden())
    assert.match(await show('money'), /−¥95\.83/)
    assert.match(await show('threshold'), /20 秒/)
    await checkStats(path.join(root, 'examples/pilot-fictional.csv'))
    await go('miss')
    assert.equal(await page.locator('#pairs tr').count(), 1)
    assert.match(await show('pairs'), /B \/ 01/)
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
    assert.equal(await page.locator('#pairs tr').count(), 3)
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    assert.equal(await page.locator('#pairs tr').count(), 1)
    await go('all')
    for (const w of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width: w, height: 960 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w)
    }
    await go('allocate')
    for (const [field, value] of Object.entries({
      a: 'u1',
      b: 'u2',
      campaign: 'client1',
      ids: 'C1\nC2\nC3\nC4\nC5',
    })) {
      await page.locator('#assignForm [name=' + field + ']').fill(value)
    }
    await page.locator('#assignForm button[type=submit]').click()
    let assignments = []
    for (const button of await page.locator('#allocation button').all()) {
      const csv = fs
        .readFileSync(await download(button), 'utf8')
        .trim()
        .split(/\r?\n/)
      assert.equal(csv.length, 6)
      assert.doesNotMatch(csv[0], /truth|flagged/)
      assignments.push(csv.slice(1).map((r) => r.split(',')))
    }
    assert.equal(assignments.length, 2)
    assert.equal(new Set(assignments[0].map((r) => r[1])).size, 5)
    assert.ok([2, 3].includes(assignments[0].filter((r) => r[2] === 'manual').length))
    for (let i = 0; i < 5; i++) {
      const a = assignments[0][i],
        b = assignments[1][i]
      assert.equal(a[1], b[1])
      assert.notEqual(a[2], b[2])
      assert.notEqual(a[3], b[3])
    }
    await page.locator('#assignForm [name=b]').fill('u1')
    assert.equal(await page.locator('#allocation button').count(), 0)
    await page.locator('#assignForm button[type=submit]').click()
    assert.match(await show('allocationError'), /不同/)
    await page.keyboard.press('Escape')
    await go('blank')
    await go('add')
    const fill = (id, value) => page.locator('#pairForm [name=' + id + ']').fill(value)
    for (const [field, value] of Object.entries({
      campaign: 'G01',
      clip: 'C01',
      truth: 'e1|e2',
      manual_reviewer: 'r1',
      assisted_reviewer: 'r1',
      manual_active: '65.5',
      assisted_active: '30',
      assisted_wait: '7',
      manual_flagged: 'e1|e2',
      assisted_flagged: 'e2|fp1',
    }))
      await fill(field, value)
    const save = () => page.locator('#pairForm button[type=submit]').click()
    await save()
    assert.match(await show('formError'), /同一位/)
    await fill('assisted_reviewer', 'r2')
    await save()
    assert.equal(await show('saved'), '+35.5 秒')
    assert.equal(await show('lost'), '1 项')
    assert.equal(await show('money'), '—')
    for (const [id, num] of Object.entries({ rate: '180', volume: '100', per: '1', fixed: '50' }))
      await page.locator('#' + id).fill(num)
    assert.equal(await show('money'), '¥27.50 / 月')
    const exported = await download(page.locator('#export'))
    await checkStats(exported)
    const text = fs.readFileSync(exported, 'utf8')
    await go('blank')
    await load(text)
    await page.getByText('+35.5 秒', { exact: true }).first().waitFor()
    for (const bad of [
      text.replace(',r2,', ',r1,'),
      text.replace('G01,C01,assisted', 'G01,C01,manual'),
      text.replace(',e1|e2,', ',e1,'),
      text.replace('65.5', 'NaN'),
      text.replace('65.5', '0'),
      text.replace('65.5', '0.0001'),
      text.replace('e2|fp1', 'e2|e2'),
      text.replace('G01', '=SUM(A)'),
      text.trim().split(/\r?\n/).slice(0, 2).join('\n'),
      text + sample.split('\n').slice(1, 3).join('\n'),
    ]) {
      await page.locator('#feedback').evaluate((el) => {
        el.textContent = ''
      })
      await load(bad)
      await page
        .locator('#feedback')
        .getByText(/未替换原表/)
        .waitFor()
      assert.equal(await show('saved'), '+35.5 秒')
    }
    await load(sample)
    await page.getByText('虚构示例 · 不计作实绩', { exact: true }).waitFor()
    const clean = sample.split('\n')[0] + '\nK,X,manual,m,30,0,,\nK,X,assisted,n,40,0,,'
    await load(clean)
    await page.getByText('−10 秒', { exact: true }).first().waitFor()
    await checkStats(await download(page.locator('#export')))
    assert.equal(await page.locator('#graph .line').first().locator('strong').first().innerText(), '—')
    await page.locator('#pairs tr button').first().click()
    await fill('manual_active', '55')
    await save()
    assert.equal(await show('saved'), '+15 秒')
    page.once('dialog', (d) => d.accept())
    await page.locator('#pairs tr button').last().click()
    await page.locator('#pairs .empty').waitFor()
    assert.equal(await show('saved'), '—')
    assert.deepEqual(problems, [])
    console.log(
      'Pilot checks passed: offline UI, anonymous allocation, paired metrics vs Python, new misses, cost scenarios, print, CSV round trips and invalid input.',
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
