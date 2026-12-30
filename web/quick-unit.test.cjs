const { test } = require('node:test')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const { outputFiles } = esbuild.buildSync({
  stdin: {
    contents: ['money', 'media', 'planner', 'verdict', 'report', 'ticket', 'brief', 'work']
      .map((n) => "export * from './src/quick/" + n + "'")
      .join('\n'),
    resolveDir: __dirname,
  },
  bundle: true,
  format: 'cjs',
  target: 'node22',
  write: false,
})
const mod = { exports: {} }
new Function('module', outputFiles[0].text)(mod)
const q = mod.exports
const line = (text, score = 0.96) => ({ box: [0.2, 0.15, 0.7, 0.24], text, score })
const frame = (text, time = 1, score) => ({
  time,
  thumb: 'data:image/jpeg;base64,QQ==',
  lines: [line(text, score)],
  ms: 30,
  limited: false,
  reason: 'test',
})
const sample = (text, other = {}) => ({
  poster: false,
  frames: [frame(text)],
  cues: [],
  spec: { ...q.emptyBrief, price: '39', voice: false, forbidden: '' },
  duration: 12,
  sampleCount: 72,
  warnings: [],
  took: 1,
  ...other,
})
const run = (r) => q.checkSession(r)
test('normalize amounts to cents without binary floating point comparisons', () => {
  for (const [input, expected] of [
    ['39元', 3900],
    ['六罐装到售价三十九元', 3900],
    ['整箱一百二十九元', 12900],
    ['十九点九元', 1990],
    ['九块九', 990],
    ['十二元五角', 1250],
    ['十二元五分', 1205],
    ['三十九元五角六分', 3956],
    ['到手价￥９．９９', 999],
    ['三十九元一开就很夏天', 3900],
    ['¥0.01', 1],
    ['￥1,299.50', 129950],
    ['一百零一元', 10100],
    ['两千三百四十五元', 234500],
    ['零元', 0],
    ['9.9元起', 990],
  ]) {
    const hits = q.amounts(input)
    assert.equal(hits.length, 1, input)
    assert.equal(hits[0].cents, expected, input)
  }
  assert.equal(q.yuan(' ０.１ '), 10)
  assert.equal(q.printPrice(0), '0 元')
  assert.equal(q.printPrice(10000), '100 元')
  for (const s of ['-1', '03', '1.222', '1234567', '0x21', 'NaN', '1e2', '39元起', '9,900'])
    assert.equal(q.yuan(s), null, s)
})
test('units, quantities, dates and malformed price fragments require caution', () => {
  for (const s of [
    '剩余39秒',
    '每瓶330毫升',
    '满300减20',
    '倒计时三十九秒',
    '买两瓶',
    '29.999元',
    '39万元',
    '9.9折',
    '39元旦',
    '3D元素',
    '一块蛋糕',
    '只要3秒',
    '三十六个月',
    '今年2026',
    '一百二元',
  ])
    assert.deepEqual(q.amounts(s), [], s)
  for (const s of [
    '满一百元减二十元',
    '不是五十九元是三十九元',
    '原价59元',
    '今天不卖九十九元',
    '无需再付十元运费',
    '定金19元',
    '十九点九元起',
    '现在事实九点九元',
    '这款布止三十九元',
    '第2件九块九',
    '每瓶59元',
    '券前价79元',
    '优惠后省20元',
    '这包低至¥19',
  ]) {
    const hits = q.amounts(s)
    assert.ok(hits.length > 0 && hits.every((h) => h.context), s)
    assert.notEqual(run(sample(s))[0].state, 'attention', s)
  }
})
test('brief validation and source separation', () => {
  const v = { ...q.emptyBrief, forbidden: '最 低，最低，最 低；第一', outro: '全网最低' }
  assert.equal(q.terms(v.forbidden).length, 2)
  assert.ok(q.validate(v, false))
  assert.equal(q.validate(v, true), '')
  assert.ok(q.validate({ ...v, price: '¥1.555' }, true))
  const b = sample('到手价 39 元', {
    spec: q.demoBrief,
    cues: [{ source: 'captions', start: 8, end: 11, text: '立即选购', score: null }],
  })
  const checks = run(b)
  assert.equal(checks.find((c) => c.group === 'outro').state, 'review')
  assert.equal(checks.find((c) => c.group === 'price').state, 'observed')
  assert.equal(checks.find((c) => c.group === 'avoid').state, 'observed')
})
test('unobserved, weak, conditional and cross-channel amounts stay reviewable', () => {
  assert.equal(run(sample('没有金额'))[0].state, 'review')
  assert.equal(run(sample('39元', { frames: [frame('59元', 1, 0.52)] }))[0].state, 'review')
  assert.equal(run(sample('59元', { frames: [frame('原价', 1), frame('59元', 1.01)] }))[0].state, 'review')
  assert.equal(run(sample('59元', { frames: [frame('59元'), frame('39元', 4)] }))[0].state, 'review')
  assert.equal(run(sample('59元'))[0].state, 'attention')
  const voice = { source: 'voice', text: '三十九元', start: 0.8, end: 2, score: 0.85 }
  const r = sample('59元', { cues: [voice] })
  assert.equal(run(r)[0].title, '画面 59 元，口播 39 元')
  r.spec.price = ''
  assert.equal(run(r)[0].state, 'review')
  r.frames = [frame('39元')]
  r.cues = [{ ...voice, text: '五十九元' }]
  r.spec.price = '39'
  assert.equal(run(r)[0].state, 'review')
})
test('blank pictures and misplaced requirements cannot pass', () => {
  const brief = { ...q.demoBrief, price: '' }
  const r = sample('立即选购', { spec: brief })
  assert.equal(run(r).find((c) => c.group === 'outro').state, 'review')
  r.frames = [frame('青柚', 1), frame('立即选购', 11)]
  assert.equal(run(r).find((c) => c.group === 'intro').state, 'observed')
  assert.equal(run(r).find((c) => c.group === 'outro').state, 'observed')
  r.frames = [{ ...frame(''), lines: [] }]
  assert.ok(run(r).every((c) => c.state === 'review'))
})
test('version comparison keeps new omissions distinct and invalidates changed evidence', () => {
  const a = run(
    sample('59元', {
      spec: q.demoBrief,
      frames: [frame('青柚'), frame('59元', 5), frame('全网最低', 7), frame('立即选购', 10)],
    }),
  )
  const b = run(
    sample('39元', { spec: q.demoBrief, frames: [frame('青柚'), frame('39元', 5), frame('探索更多', 10)] }),
  )
  const diff = q.difference(a, b)
  assert.deepEqual(
    diff.fresh.map((x) => x.group),
    ['outro'],
  )
  assert.deepEqual(
    diff.cleared.map((x) => x.group),
    ['price', 'avoid'],
  )
  const marks = { price: { decision: 'dismiss', note: '核过' } }
  assert.deepEqual(q.retainMarks(marks, a, b), {})
  assert.deepEqual(q.retainMarks(marks, a, a), marks)
})
test('parse real timing, reject partial or out-of-range subtitle imports', () => {
  const s =
    'WEBVTT\r\n\r\n00:00.010 --> 00:02.001 align:start\r\n<b>第一句</b>\r\n\r\n00:02.500 --> 00:03.300\r\n第二句'
  assert.deepEqual(
    q.captions(s, 4).map((c) => c.text),
    ['第一句', '第二句'],
  )
  assert.equal(q.captions('1\n00:00:00,900 --> 00:00:01,800\n正文', 2)[0].end, 1.8)
  for (const broken of [
    '',
    'WEBVTT',
    '00:04.000 --> 00:03.000\n坏',
    '00:00.500 --> 00:07.500\n越界',
    '00:02.000 --> 00:03.000\n损坏\n00:01.000 --> 00:02.000\n间隔',
    '1\n00:00:01,000 --> 00:00:02,000\n\uFFFD',
  ])
    assert.throws(() => q.captions(broken, 4))
})
test('two passes do not exceed the cap or duplicate frames, and select a local flash', () => {
  for (const duration of [0.03, 0.1, 0.52, 1, 2, 8, 12, 60, 90]) {
    for (const dense of [true, false]) {
      const data = q
        .slots(duration, dense)
        .map((time, index) => ({ time, edges: new Uint8Array(256).fill(index === 6 ? 70 : 2) }))
      const ranked = q.rank(data)
      const cap = Math.min(ranked.length, q.budget(duration, dense))
      const first = q.plan(ranked, Math.ceil(0.76 * cap), [])
      const extra = q.revisit(ranked, cap, first, [], [], q.demoBrief, duration)
      const picks = [...first, ...extra]
      assert.equal(picks.length, cap)
      assert.equal(new Set(picks.map((x) => x.index)).size, cap)
      assert.ok(picks.every((x) => x.time >= 0 && x.time < duration))
      if (data.length > 8) assert.ok(picks.some((x) => x.index === 6))
    }
  }
})
test('handoff never emits executable input, original filename, raw source, or overlapping SRT', () => {
  const marker = '</script><img src=x onerror=alert(1)>'
  const r = sample('59元', {
    spec: { ...q.demoBrief, required: marker },
    frames: [frame('59元' + marker), frame('全网最低', 1.25)],
  })
  const data = {
    session: r,
    version: 1,
    checks: run(r),
    change: [],
    marks: { price: { decision: 'fix', note: marker + '\n00:00:01,000 --> 00:00:08,000' } },
  }
  const html = q.reportHTML(data, true)
  assert.ok(
    !html.includes(marker) && html.includes('&lt;/script&gt;') && html.includes('Content-Security-Policy'),
  )
  assert.ok(html.includes('data:image/jpeg'))
  assert.ok(!q.reportHTML(data, false).includes('data:image/jpeg'))
  const srt = q.srt(data)
  assert.ok(!srt.includes('<') && !srt.includes('onerror=alert(1)>'))
  assert.equal((srt.match(/-->/g) || []).length, srt.trim().split('\r\n\r\n').length)
  assert.equal(q.srtTime(60.009), '00:01:00,009')
  const raw = JSON.parse(q.recordJSON(data))
  assert.ok(!('thumb' in raw.frames[0]))
  assert.ok(!('file' in raw))
  assert.equal(raw.marks.price.note, data.marks.price.note)
})
test('a recheck file contains no footage, transcription or private comments and rejects incompatible data', () => {
  const session = sample('59元', {
    spec: q.demoBrief,
    cues: [{ source: 'voice', start: 0.5, end: 1.5, text: '我的秘密台词', score: 0.9 }],
  })
  const data = {
    session,
    version: 3,
    checks: run(session),
    change: [],
    marks: { price: { decision: 'fix', note: '我的建议不外传' } },
  }
  const raw = q.ticketJSON(data)
  assert.ok(!raw.includes('我的') && !raw.includes('59元') && !raw.includes('jpeg'))
  const imported = q.parseTicket(raw, false)
  assert.equal(imported.prior.version, 3)
  assert.deepEqual(imported.spec, q.demoBrief)
  assert.deepEqual(imported.prior.manual, ['price'])
  assert.throws(() => q.parseTicket(raw, true))
  assert.throws(() => q.parseTicket(q.recordJSON(data), false))
  for (const bad of [
    (r) => r.rows.pop(),
    (r) => r.rows.push(r.rows[0]),
    (r) => (r.rows[0].id = '__proto__'),
    (r) => (r.hadVoice = 1),
    (r) => (r.spec.price = 'nonsense'),
    (r) => (r.spec.outro = '新要求'),
    (r) => (r.spec.forbidden = null),
    (r) => (r.spec.voice = false),
    (r) => (r.version = -1),
    (r) => (r.rows[0].state = 'approved'),
    (r) => (r.rows[0].fix = 'yes'),
  ]) {
    const value = JSON.parse(raw)
    bad(value)
    assert.throws(() => q.parseTicket(JSON.stringify(value), false))
  }
})
test('pasted suggestions keep source phrases and refuse unsupported or contradictory instructions', () => {
  const raw =
    '到手价 39 元。\n片头 3 秒必须出现“青柚”。\n片尾保留“立即选购”。\n不要出现“全网最低”。\n最好保留气泡升起的镜头。'
  const draft = q.draftBrief(raw, false)
  assert.deepEqual(
    draft.map((x) => x.field),
    ['price', 'intro', 'outro', 'forbidden', undefined],
  )
  assert.equal(draft[1].source, '片头 3 秒必须出现“青柚”')
  assert.deepEqual(q.applyDraft(draft, [true, true, true, true, true], q.emptyBrief, false), q.demoBrief)
  assert.equal(q.applyDraft(draft, [true, true, false, false], q.emptyBrief, false).outro, '')
  for (const text of [
    '原价 99 元，售价 49 元',
    '售价 39 元；到手价 29 元',
    '口播必须念出“到手价 39 元”',
    '禁止漏掉“立即选购”',
    '不要忘记展示“二维码”',
    '片头 5 秒必须出现“商品名”',
    '可以保留“原价”',
    '片尾不能出现“二维码”',
    '如果卖完则显示“缺货”',
    '展示“已售”但不要展示“售罄”',
  ]) {
    const rows = q.draftBrief(text, false)
    assert.ok(
      rows.every((r) => !r.field && r.source.length > 0),
      text,
    )
  }
  assert.throws(() => q.draftBrief('文字\n'.repeat(41), false))
  assert.equal(q.draftBrief('片头出现“品牌”', true)[0].field, undefined)
  assert.equal(q.draftBrief('画面出现“夏日特供”', false)[0].field, 'required')
})
test('timecoded human annotations stay distinct from OCR and never leak pictures into rechecks or data', () => {
  const session = sample('39元')
  const checks = run(session)
  const pins = [
    {
      id: 2,
      at: 3.405,
      text: 'Logo 向左移 <svg onload=alert(1)> {\\i1}',
      thumb: frame('').thumb,
      point: [0.23, 0.98],
    },
    { id: 1, at: 0.005, text: '留白', thumb: frame('').thumb },
    { id: 3, at: 3.45, text: '这两句放慢一点', thumb: frame('').thumb },
  ]
  const r = {
    session,
    checks,
    marks: { price: { decision: 'dismiss', note: '' } },
    version: 1,
    change: [],
    pins,
  }
  assert.equal(q.followupCount(r), 3)
  assert.equal(q.todo(r).length, 0)
  const html = q.reportHTML(r, true),
    lite = q.reportHTML(r, false)
  assert.match(html, /人工批注 · 仅本版/)
  assert.match(html, /left:23%;top:98%/)
  assert.match(html, /&lt;svg/)
  assert.ok(!html.includes('<svg'))
  assert.ok(!lite.includes('data:image'))
  assert.ok(lite.includes('位置从左 23%，从上 98%'))
  const plain = q.sendText(r)
  assert.ok(plain.indexOf('留白') < plain.indexOf('向左移'))
  assert.equal(plain.match(/人工批注/g).length, 3)
  const srt = q.srt(r)
  assert.equal(srt.match(/ --> /g).length, 2)
  assert.ok(!srt.includes('<svg') && !srt.includes('{'))
  assert.match(srt, /00:00:00,000 -->/)
  assert.match(srt, /人工批注】位置从左 23%/)
  const data = q.recordJSON(r)
  assert.equal(JSON.parse(data).annotations.length, 3)
  assert.deepEqual(JSON.parse(data).annotations[0].point, [0.23, 0.98])
  assert.ok(!data.includes('base64'))
  const ticket = q.ticketJSON(r)
  assert.ok(!ticket.includes('留白') && !ticket.includes('annotations') && !ticket.includes('base64'))
  assert.equal(q.srt({ ...r, session: { ...session, poster: true } }), '')
})
test('long cuts keep flash candidates close to intro and outro anchors at a fixed OCR cap', () => {
  for (const duration of [30, 60, 90])
    for (const dense of [false, true]) {
      const times = q.slots(duration, dense)
      const near = times.findIndex((t) => t - times[0] > 0.65)
      const far = times.length - 1 - near
      const data = times.map((time, i) => ({
        time,
        edges: new Uint8Array(256).fill(i === near || i === far ? 86 : 2),
      }))
      const scored = q.rank(data),
        limit = q.budget(duration, dense)
      const first = q.plan(scored, Math.ceil(0.76 * limit), [])
      assert.ok(first.some((x) => x.index === near && x.reason === '短时贴片'))
      assert.ok(first.some((x) => x.index === far && x.reason === '短时贴片'))
      const all = first.concat(q.revisit(scored, limit, first, [], [], q.demoBrief, duration))
      assert.equal(all.length, limit)
      assert.equal(new Set(all.map((x) => x.index)).size, limit)
    }
})
test('a private working copy binds to file contents, reruns decisions and rejects modified records', async () => {
  const file = new Blob(['fake-image-1'])
  const clip = { duration: 12, poster: false, file }
  const job = sample('59元')
  const checks = run(job)
  const data = {
    session: job,
    version: 3,
    change: [],
    checks,
    marks: { price: { decision: 'fix', note: '价签需要修改' } },
    pins: [{ id: 2, at: 1.01, thumb: 'data:image/jpeg;base64,QQ==', text: '请右移', point: [0.125, 0.39] }],
  }
  const json = await q.workJSON(data, file),
    content = JSON.parse(json)
  const blob = (data) => new Blob([JSON.stringify(data)])
  const work = await q.readWork(blob(content), clip)
  assert.equal(work.annotations.length, 1)
  assert.equal(work.ticket.prior.version, 3)
  assert.ok(!json.includes('59元') && !json.includes('thumb') && !json.includes('fake-image-1'))
  assert.ok(!json.includes('data:image/'))
  assert.equal((await q.restoreMarks(work, job, checks)).marks.price.decision, 'fix')
  const edited = sample('39元')
  const restored = await q.restoreMarks(work, edited, run(edited))
  assert.equal(restored.marks.price.decision, 'pending')
  assert.equal(restored.marks.price.note, '价签需要修改')
  assert.ok(restored.warnings.some((w) => w.includes('重新判断')))
  await assert.rejects(
    q.readWork(blob(content), { ...clip, file: new Blob(['fake-image-2']) }),
    /素材与草稿不匹配/,
  )
  for (const change of [
    (obj) => (obj.annotations[0].point = [1, -0.5]),
    (obj) => (obj.annotations[0].point = ['1', true]),
    (obj) => (obj.annotations[0].at = 12.9),
    (obj) => (obj.annotations[0].text = 'x'.repeat(241)),
    (obj) => (obj.marks[0].id = '__proto__'),
    (obj) => (obj.marks[0].decision = 'sent'),
    (obj) => obj.marks.push(obj.marks[0]),
    (obj) => (obj.extra = [1, 1]),
    (obj) => (obj.extra = Array.from({ length: 9 }, (_, i) => i)),
    (obj) => (obj.subtitles = 'no'),
    (obj) => (obj.ticket.spec.price = '-2.4'),
    (obj) => (obj.source.sha256 = 'abc'),
    (obj) => (obj.schema = 'cutpact.recheck/1'),
  ]) {
    const variant = structuredClone(content)
    change(variant)
    await assert.rejects(q.readWork(blob(variant), clip))
  }
  await assert.rejects(q.readWork(new Blob([' '.repeat(262145)]), clip), /256 KB/)
  const captioned = {
    ...job,
    cues: [{ text: '字幕应当另外提供', start: 1, end: 2, source: 'captions', score: null }],
  }
  const saved = await q.workJSON({ ...data, session: captioned }, file)
  assert.ok(!saved.includes('字幕应当另外提供'))
  const attached = await q.readWork(new Blob([saved]), clip)
  assert.equal((await q.restoreMarks(attached, job, checks)).marks.price.decision, 'pending')
})
test('a price conflict first noticed in a revision must be counted even if no price was originally requested', () => {
  const noPrice = { ...q.emptyBrief, price: '', forbidden: '全网最低', voice: false }
  const prior = run(sample('品牌主图', { spec: noPrice }))
  const now = run(sample('价格59元 价格39元', { spec: noPrice }))
  assert.deepEqual(
    q.difference(prior, now).fresh.map((c) => c.id),
    ['price'],
  )
})

test('contract and media use the same CNY examples as the studio', () => {
  const rows = [...require('../research/price_cases.json'), ...require('../research/price_followup.json')]
  assert.equal(rows.length, 156)
  for (const item of rows) {
    const expected = item.kind === 'direct' ? [item.cents] : []
    const hits = q
      .amounts(item.text)
      .filter((v) => !v.context)
      .map((v) => v.cents)
    const draft = q
      .draftBrief(item.text, false)
      .filter((v) => v.field === 'price')
      .map((v) => q.yuan(v.values[0]))
    assert.deepEqual(draft, expected, 'contract: ' + item.text)
    assert.deepEqual(hits, expected, 'media: ' + item.text)
    if (!expected.length) assert.notEqual(run(sample(item.text))[0].state, 'attention', item.text)
  }
})
test('valid thousands and fractional digits survive formatting while eligibility stays local to the evidence', () => {
  for (const cents of [1, 5, 9, 10, 99, 105, 333, 99999, 100000, 760199, 6000898, 99999999]) {
    const major = Math.floor(cents / 100)
    const minor = String(cents % 100).padStart(2, '0')
    for (const amount of [major.toLocaleString('en-US') + '.' + minor, major + '.' + minor]) {
      assert.equal(q.amounts('实付￥' + amount)[0].cents, cents)
      assert.equal(q.amounts('实付 ' + amount + ' 元')[0].cents, cents)
      assert.ok(q.amounts('首购实付 ' + amount + ' 元')[0].context)
    }
  }
  const split = (time) => run(sample('29 元', { frames: [frame('会员专享', time), frame('29 元', 1.01)] }))[0]
  assert.equal(split(1).state, 'review')
  assert.match(split(1).detail, /会员/)
  assert.deepEqual(
    split(1).proof.map((p) => p.text),
    ['29 元', '会员专享'],
  )
  assert.equal(split(3).state, 'attention')
})
