import type { Check } from './verdict'
import { bucket, decision, emptyMark, sources } from './verdict'
import type { Session, Marks, Pin } from './types'
import { timeOf } from './media'

export type RecordSet = {
  session: Session
  checks: Check[]
  marks: Marks
  pins?: Pin[]
  version: number
  change: string[]
}
const esc = (v: string) =>
  v
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const plain = (v: string) =>
  v
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const pos = (r: Session, t: number) => (r.poster ? '封面' : timeOf(t))
function info(s: Session) {
  const n = s.frames.length
  const voice = s.cues.filter((c) => c.source === 'voice').length
  const captions = s.cues.length - voice
  return s.poster
    ? '单张封面'
    : timeOf(s.duration) +
        ' · ' +
        s.sampleCount +
        ' 个候选时刻 · 抽查 ' +
        n +
        ' 帧 · 口播 ' +
        voice +
        ' 段 · 字幕 ' +
        captions +
        ' 条'
}
const limits = '机器抽查可能漏掉小字、短暂贴片或听错金额。请以原片和约定为准，本记录不能代替人工验收。'
export function todo({ checks, marks }: RecordSet) {
  return checks.filter(
    (c) =>
      marks[c.id]?.decision === 'fix' ||
      (c.state !== 'observed' && marks[c.id]?.decision !== 'dismiss') ||
      (!!marks[c.id]?.note.trim() && marks[c.id]?.decision !== 'dismiss'),
  )
}

export function followupCount(data: RecordSet) {
  return todo(data).length + (data.pins?.length || 0)
}
function locationLabel(p: Pin) {
  return p.point
    ? '位置从左 ' + Math.round(100 * p.point[0]) + '%，从上 ' + Math.round(100 * p.point[1]) + '%'
    : ''
}
function noteLabel(p: Pin) {
  return (p.point ? locationLabel(p) + ' · ' : '') + plain(p.text)
}
export function sendText(data: RecordSet) {
  const { session, version, marks } = data
  const rows = todo(data).map((c) => {
    const mark = marks[c.id] || emptyMark
    return {
      at: c.anchor,
      text:
        '【' +
        pos(session, c.anchor) +
        ' · ' +
        decision[mark.decision] +
        '】' +
        plain(c.title) +
        '\n' +
        plain(mark.note.trim() || c.tip),
    }
  })
  for (const pin of data.pins || [])
    rows.push({ at: pin.at, text: '【' + pos(session, pin.at) + ' · 人工批注】\n' + noteLabel(pin) })
  rows.sort((a, b) => a.at - b.at)
  return [
    '帧契 · 第 ' + version + ' 版复核清单',
    info(session),
    ...data.change,
    ...session.warnings,
    ...(rows.length ? rows.map((v) => v.text) : ['暂无标记为待确认或请修改的条目。']),
    limits,
  ].join('\n\n')
}
export function srtTime(s: number) {
  const ms = Math.max(0, Math.round(s * 1000))
  const pair = (n: number) => String(n).padStart(2, '0')
  return (
    pair(Math.floor(ms / 3600000)) +
    ':' +
    pair(Math.floor(ms / 60000) % 60) +
    ':' +
    pair(Math.floor(ms / 1000) % 60) +
    ',' +
    String(ms % 1000).padStart(3, '0')
  )
}
export function srt(data: RecordSet) {
  if (data.session.poster) return ''
  const events = todo(data).map((c) => {
    const mark = data.marks[c.id] || emptyMark
    const row =
      '【' +
      decision[mark.decision] +
      '】' +
      plain(c.title) +
      (mark.note.trim() ? ' · ' + plain(mark.note) : '')
    return { at: c.anchor, row }
  })
  for (const pin of data.pins || []) events.push({ at: pin.at, row: '【人工批注】' + noteLabel(pin) })
  return timelineSRT(data.session.duration, events)
}
export function timelineSRT(duration: number, events: { at: number; row: string }[]) {
  const groups: { from: number; until: number; rows: string[] }[] = []
  for (const { at, row } of [...events].sort((a, b) => a.at - b.at)) {
    const ms = Math.round(at * 1000)
    const last = groups.at(-1)
    const end = Math.max(1, Math.round(duration * 1000))
    const from = Math.max(0, Math.min(ms - 240, end - 900))
    const until = Math.min(end, ms + 1460)
    if (last && from - last.from < 650) {
      last.rows.push(row)
      last.until = Math.max(last.until, until)
    } else {
      if (last) last.until = Math.min(last.until, from)
      groups.push({ from, until, rows: [row] })
    }
  }
  return groups
    .map(
      (g, i) =>
        i +
        1 +
        '\r\n' +
        srtTime(g.from / 1000) +
        ' --> ' +
        srtTime(g.until / 1000) +
        '\r\n' +
        g.rows.map((s) => plain(s.replaceAll('-->', '→')).replace(/[{}]/g, '')).join('\r\n') +
        '\r\n',
    )
    .join('\r\n')
}
export function recordJSON(data: RecordSet) {
  const { frames, ...fields } = data.session
  return (
    JSON.stringify(
      {
        schema: 'cutpact.browser/1',
        version: data.version,
        change: data.change,
        limitations: limits,
        ...fields,
        frames: frames.map(({ time, lines, limited, ms, reason }) => ({ time, lines, limited, ms, reason })),
        checks: data.checks,
        marks: data.marks,
        annotations: (data.pins || []).map(({ at, text, point }) => ({ at, text, point })),
      },
      null,
      2,
    ) + '\n'
  )
}
function brief(s: Session) {
  return [
    ['约定价', s.spec.price],
    ['画面必需', s.spec.required],
    ['避用词', s.spec.forbidden],
    ...(s.poster
      ? []
      : [
          ['片头 3 秒', s.spec.intro],
          ['片尾 3 秒', s.spec.outro],
        ]),
  ]
    .filter((pair) => pair[1].trim())
    .map((pair) => '<p><b>' + pair[0] + '</b>　' + esc(pair[1]) + '</p>')
    .join('')
}
function pinHTML(data: RecordSet, withPictures: boolean) {
  if (!data.pins?.length) return ''
  const head =
    '<h2 class="notes">人工批注 · 仅本版</h2><p>以下是人工写下的修改意见。标记以画面左上角为起点，横向向右、纵向向下。</p>'
  return (
    head +
    data.pins
      .map((pin, i) => {
        const dot = pin.point?.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
          ? '<i style="left:' + 100 * pin.point[0] + '%;top:' + 100 * pin.point[1] + '%"></i>'
          : ''
        const picture =
          withPictures && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(pin.thumb)
            ? '<figure><div class="point"><img src="' +
              pin.thumb +
              '" alt="人工批注所在画面">' +
              dot +
              '</div><figcaption>' +
              pos(data.session, pin.at) +
              '</figcaption></figure>'
            : ''
        return (
          '<article><div><div class="label">人工批注 ' +
          (i + 1) +
          '　' +
          pos(data.session, pin.at) +
          '</div><blockquote>' +
          esc(pin.text) +
          '</blockquote><p>' +
          locationLabel(pin) +
          '</p></div>' +
          picture +
          '</article>'
        )
      })
      .join('')
  )
}
export function reportHTML(data: RecordSet, withPictures: boolean) {
  const { checks, session, marks, version } = data
  const sections = checks
    .map((c, n) => {
      const mark = marks[c.id] || emptyMark
      const sample = c.proof.find((p) => p.kind === 'screen')
      const image = sample && session.frames.find((f) => f.time === sample.at)?.thumb
      const show = withPictures && image && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image)
      const citations = c.proof
        .slice(0, 6)
        .map(
          (p) =>
            '<li><time>' + pos(session, p.at) + '</time>　' + sources[p.kind] + ' · ' + esc(p.text) + '</li>',
        )
        .join('')
      return (
        '<article><div><div class="label">' +
        String(n + 1).padStart(2, '0') +
        '　' +
        pos(session, c.anchor) +
        '　' +
        bucket[c.state] +
        '　/　' +
        decision[mark.decision] +
        '</div><h2>' +
        esc(c.title) +
        '</h2><p>' +
        esc(c.detail) +
        '</p><p class="tip">' +
        esc(c.tip) +
        '</p>' +
        (mark.note.trim() ? '<blockquote>复核意见　' + esc(mark.note) + '</blockquote>' : '') +
        (citations ? '<ul>' + citations + '</ul>' : '') +
        (c.proof.length > 6 ? '<p>另有 ' + (c.proof.length - 6) + ' 条记录，详见数据文件。</p>' : '') +
        '</div>' +
        (show
          ? '<figure><img src="' +
            image +
            '" alt="该条记录的画面证据"><figcaption>' +
            pos(session, sample!.at) +
            '</figcaption></figure>'
          : '') +
        '</article>'
      )
    })
    .join('')
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src data:; base-uri &#39;none&#39;; form-action &#39;none&#39;"><meta name="viewport" content="width=device-width,initial-scale=1"><title>帧契 · 复核清单</title><style>' +
    'body{margin:0;background:#f1f4f1;color:#20332b;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}main{max-width:880px;margin:auto;background:white;padding:4% 5%;overflow-wrap:anywhere}header{padding-bottom:24px;border-bottom:3px solid #194c3e}small,.label{color:#285f4d;font-weight:650;letter-spacing:.08em}h1{font-size:30px;margin:12px 0 8px}h2{font-size:20px;margin:7px 0}article{display:flex;justify-content:space-between;gap:18px;break-inside:avoid;border-bottom:1px solid #d9e2dc;padding:22px 0}article>div{min-width:0}p{margin:5px 0}time,figcaption{font:13px monospace;color:#325946}ul{padding:0;list-style:none;font-size:14px}blockquote{white-space:pre-wrap;font-weight:600;background:#f0f6eb;margin:12px 0;padding:12px;border-left:3px solid #7ba654}.tip{color:#704a14}figure{margin:0;flex:0 0 min(27%,155px);text-align:center}img{width:100%;max-height:245px;object-fit:contain;border-radius:7px}.notes{margin:32px 0 8px}.point{position:relative}.point img{display:block;width:100%;max-height:none}.point i{position:absolute;display:block;width:13px;height:13px;transform:translate(-50%,-50%);border-radius:50%;border:2px solid #e4571c;outline:2px solid white;box-shadow:0 1px 4px #101d14}.point{margin:5px}.label{break-after:avoid}footer{margin-top:26px;font-size:13px;color:#476458}@media(max-width:540px){article{display:block}img{margin-top:10px;max-height:300px}}@media print{body{background:white;font-size:10pt}main{padding:0}article{break-inside:avoid}@page{size:A4;margin:14mm}}</style></head><body>' +
    '<main><header><small>帧契　CutPact　 /　 本机快检</small><h1>复核清单 · 第 ' +
    version +
    ' 版</h1><p>' +
    info(session) +
    '</p><p>' +
    checks.length +
    ' 项核对 · ' +
    (data.pins?.length ? data.pins.length + ' 条人工批注 · ' : '') +
    followupCount(data) +
    ' 项待跟进</p>' +
    brief(session) +
    [...data.change, ...session.warnings, limits].map((s) => '<p class="tip">' + esc(s) + '</p>').join('') +
    '</header>' +
    sections +
    pinHTML(data, withPictures) +
    '<footer>时间码来自浏览器解码。请核对原始素材后再发布。导出的意见和画面可能涉及未发布信息，请妥善保管。</footer></main></body></html>'
  )
}
export function download(data: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
}
