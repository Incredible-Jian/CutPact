const { test } = require('node:test')
const assert = require('node:assert/strict')
const { outputFiles } = require('esbuild').buildSync({
  entryPoints: [require.resolve('./src/quick/exchange.ts')],
  bundle: true,
  format: 'cjs',
  target: 'node22',
  write: false,
})
const fixture = { exports: {} }
new Function('module', outputFiles[0].text)(fixture)
const x = fixture.exports
const item = (at, heading = '核对金额') => ({
  at,
  heading,
  context: '画面 59 元',
  guidance: '',
  image: '',
  point: null,
})
const sheet = () => x.makeSheet(1, 12, false, [item(4.75), item(7.58, '核对贴片')])
const comment = (choice = 'change', n = 0, text = '改为 39 元') => ({ item: n, choice, text })
test('sharing is an explicit subset, independent of the private draft, notes, media and source names', async () => {
  const data = {
    version: 1,
    session: {
      poster: false,
      duration: 12,
      frames: [{ time: 4.75, thumb: 'private-bitmap' }],
      cues: [{ text: 'private-cue' }],
      spec: { price: 'internal-spec' },
    },
    checks: [
      {
        id: 'c',
        title: '核对金额',
        detail: '只供核对的说明',
        proof: [{ kind: 'screen', at: 4.75, text: 'private-cue' }],
        anchor: 4.6,
        state: 'attention',
      },
      { id: 'other', title: '非入选事项', detail: 'internal-only', proof: [], anchor: 7.3, state: 'observed' },
    ],
    marks: { c: { decision: 'fix', note: 'private-note' } },
    pins: [{ id: 5, at: 2, thumb: 'private-thumb', text: 'private-pin' }],
  }
  const list = x.offerItems(data),
    selected = list.flatMap(({ initial }, i) => (initial ? [i] : []))
  assert.deepEqual(selected, [1])
  const subjects = x.pickSubjects(list, selected, false, false)
  const doc = await x.makeSheet(1, 12, false, subjects)
  const raw = JSON.stringify(doc)
  assert.equal(doc.items[0].at, 4.75)
  assert.ok(!/private-|internal-|非入选事项/.test(raw))
  assert.equal(x.pickSubjects(list, selected, true, true)[0].guidance, 'private-note')
  assert.deepEqual(await x.parseSheet(raw), doc)
  const r = x.makeReply(doc, '品牌 A', [comment()])
  assert.deepEqual(Object.keys(r), ['schema', 'ref', 'by', 'answers'])
  assert.ok(!JSON.stringify(r).includes('只供核对的说明'))
})
test('an identical request reissued for the same cut gets a new reference, never reuses a reply', async () => {
  const first = await sheet(),
    second = await sheet(),
    r = x.makeReply(first, 'A', [comment()])
  assert.notEqual(first.ref, second.ref)
  assert.deepEqual(x.parseReply(first, JSON.stringify(r)), r)
  assert.throws(() => x.parseReply(second, JSON.stringify(r)), /不匹配/)
  const tamper = structuredClone(first)
  tamper.items[0].at = 1
  await assert.rejects(x.parseSheet(JSON.stringify(tamper)), /已改变/)
  await assert.rejects(x.parseSheet(JSON.stringify(r)), /先打开原始核对单/)
  assert.throws(() => x.parseReply(first, JSON.stringify(first)), /改选/)
})
test('untrusted imports reject invalid times, extra fields, injected URLs, malformed images and oversized files', async () => {
  const doc = await sheet()
  for (const v of [
    { at: -1 },
    { at: 13 },
    { image: 'https://unrelated.invalid/a.jpg' },
    { image: 'data:image/svg+xml;base64,QQ==' },
    { image: 'data:image/jpeg;base64,QQ==' },
    { point: [0.5, 1.01] },
    { context: 'a\u202eb' },
    { extra: 1 },
  ]) {
    await assert.rejects(x.makeSheet(1, 12, false, [{ ...item(0), ...v }]))
  }
  await assert.rejects(x.parseSheet(JSON.stringify({ ...doc, filename: 'hidden.mp4' })))
  await assert.rejects(x.parseSheet('not JSON'))
  await assert.rejects(x.readExchange(new Blob([new Uint8Array(x.limits.reply + 1)]), 'reply'), /128/)
  await assert.rejects(x.readExchange(new Blob([new Uint8Array([255])]), 'reply'), /无法读取/)
  const r = x.makeReply(doc, 'A', [comment()])
  for (const v of [
    { by: '' },
    { by: 'a'.repeat(21) },
    { by: 'A\u202e' },
    { answers: [] },
    { answers: [comment('constructor')] },
    { answers: [comment('change', 2)] },
    { answers: [comment(), comment()] },
    { answers: [comment('talk', 0, 'x'.repeat(241))] },
    { answers: [{ ...comment(), unexpected: 2 }] },
    { auth: true },
  ])
    assert.throws(() => x.parseReply(doc, JSON.stringify({ ...r, ...v })))
})
test('multiple reviewers retain dissent, missing items and every note, including untrusted text', async () => {
  const doc = await sheet()
  const a = x.makeReply(doc, 'A', [comment('change'), comment('keep', 1, '')])
  const b = x.makeReply(doc, 'B', [comment('keep', 0, '</script>\n{bad} -->')])
  const both = x.addReply(doc, [a], b)
  assert.throws(() => x.addReply(doc, both, { ...a, by: 'Ａ' }), /已存在/)
  assert.deepEqual(
    x.summarizeReplies(doc, both).map((v) => v.state),
    ['talk', 'missing'],
  )
  const sr = x.replySRT(doc, both)
  assert.match(sr, /需讨论 #1/)
  assert.match(sr, /待补充 #2/)
  assert.doesNotMatch(sr.replaceAll('-->', ''), /[<>{}]/)
  assert.equal(sr.match(/-->/g).length, 2)
  assert.match(x.summaryText(doc, both), /B · 未回复/)
  assert.match(x.summaryText(doc, [a]), /只统计已导入的 1 份回复，未收到的意见不视为同意/)
  assert.match(x.summaryText(doc, both), /改为 39 元/)
  const all = x.makeReply(doc, 'B', [comment('change'), comment('keep', 1, '没问题')])
  assert.deepEqual(
    x.summarizeReplies(doc, [a, all]).map((v) => v.state),
    ['change', 'keep'],
  )
  assert.doesNotMatch(x.replySRT(doc, [a, all]), /核对贴片/)
})
test('cover replies never become timeline subtitles and a short clip keeps timestamps in bounds', async () => {
  const still = await x.makeSheet(7, 0, true, [{ ...item(0), point: [0, 1] }])
  const reply = x.makeReply(still, '制片', [comment('talk')])
  assert.equal(x.replySRT(still, [reply]), '')
  assert.match(x.summaryText(still, [reply]), /左起 0%，上起 100%/)
  const tiny = await x.makeSheet(1, 0.21, false, [item(0), item(0.2)])
  const r = x.makeReply(tiny, 'B', [comment('change'), comment('talk', 1)])
  assert.match(x.replySRT(tiny, [r]), /00:00:00,000 --> 00:00:00,210/)
})

test('optional original matching is request-specific and never exports file bytes or a stable media digest', async () => {
  const original = new Blob(['internal-original'])
  const bare = await x.makeSheet(1, 12, false, [item(1)])
  assert.equal(bare.media, '')
  await assert.rejects(x.matchOriginal(bare, original), /没有附带/)
  const a = await x.makeSheet(2, 12, false, [item(1)], original)
  const b = await x.makeSheet(2, 12, false, [item(1)], original)
  assert.notEqual(a.media, b.media)
  assert.ok(!JSON.stringify(a).includes('internal-original'))
  assert.ok(
    !JSON.stringify(a).includes(
      require('node:crypto').createHash('sha256').update('internal-original').digest('hex'),
    ),
  )
  await x.matchOriginal(a, new Blob(['internal-original']))
  await assert.rejects(x.matchOriginal(a, new Blob(['internal-originaL'])), /与送审原件不同/)
  await assert.rejects(x.parseSheet(JSON.stringify({ ...a, media: b.media })), /已改变/)
})
