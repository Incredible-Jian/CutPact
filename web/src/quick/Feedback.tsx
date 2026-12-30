import { useState, useEffect, useRef } from 'react'
import { AttachSource, SubjectMedia } from './SubjectMedia'
import type { Clip } from './types'
import {
  ArrowLeft,
  ArrowRight,
  Captions,
  Check,
  CircleHelp,
  Download,
  FileJson,
  FileText,
  Inbox,
  LockKeyhole,
  MessagesSquare,
  PenLine,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Brand, ErrorLine, Modal, Spin } from '../ui'
import { download } from './report'
import { sampleUrl } from './source'
import { saveRequest } from './Invite'
import {
  addReply,
  choices,
  limits,
  location,
  makeReply,
  makeSheet,
  outcomes,
  parseReply,
  parseSheet,
  position,
  readExchange,
  replySRT,
  sheetCode,
  summarizeReplies,
  summaryText,
} from './exchange'
import type { Answer, Reply, RequestSheet, Subject } from './exchange'

const fallback = (e: unknown) =>
  e instanceof Error && /[一-龥]/.test(e.message) ? e.message : '无法读取文件。请选择原始 JSON 再试。'
const keys = Object.keys(choices) as Answer['choice'][]
const filePrefix = (sheet: RequestSheet) => 'CutPact-V' + sheet.version + '-' + sheetCode(sheet)
const showJSON = (sheet: RequestSheet, r: Reply) => {
  // Keep downloads distinct without exposing reviewer names in filenames.
  const suffix = crypto.randomUUID().slice(0, 8)
  download(
    JSON.stringify(r, null, 2),
    filePrefix(sheet) + '-' + suffix + '-reply.json',
    'application/json;charset=utf-8',
  )
}

async function exampleImage(name: string) {
  try {
    const image = new Image()
    image.src = sampleUrl('v1/' + name + '.jpg')
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 540 / Math.max(image.width, image.height))
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.84)
  } catch {
    return ''
  }
}
async function example() {
  const [price, flash] = await Promise.all([exampleImage('f00126'), exampleImage('f00181')])
  return makeSheet(1, 12, false, [
    {
      at: 5.25,
      heading: '画面 59 元，口播 39 元',
      context: '青柚气泡水六罐装，商单约定到手价 39 元。请核对价签。',
      guidance: '口播保留，价签改成 39 元，可以吗？',
      image: price,
      point: null,
    },
    {
      at: 7.542,
      heading: '发现“全网最低”',
      context: '商单要求避开这四个字。该贴片约持续半秒。',
      guidance: '去掉贴片，保留开罐镜头。',
      image: flash,
      point: null,
    },
  ])
}
function sampleResponses(sheet: RequestSheet): Reply[] {
  return [
    makeReply(sheet, '品牌方', [
      { item: 0, choice: 'change', text: '按商单改成 39 元，保留口播。' },
      { item: 1, choice: 'change', text: '删掉这张贴片。' },
    ]),
    makeReply(sheet, '制片', [
      { item: 0, choice: 'keep', text: '我拿到的清单是 59 元，请先核实规格。' },
      { item: 1, choice: 'change', text: '只保留开罐画面。' },
    ]),
  ]
}

function Evidence({
  sheet,
  subject,
  index,
  clip,
}: {
  sheet: RequestSheet
  subject: Subject
  index: number
  clip?: Clip
}) {
  return (
    <div className={'cp-proof' + (subject.image ? ' has-image' : '')}>
      {subject.image && (
        <div className="cp-shot">
          <img src={subject.image} loading="lazy" alt={'第 ' + (index + 1) + ' 项的画面缩略图'} />
          {subject.point && (
            <span
              aria-hidden="true"
              style={{ left: subject.point[0] * 100 + '%', top: subject.point[1] * 100 + '%' }}
            />
          )}
        </div>
      )}
      <div>
        <div className="cp-clock">
          <b>{String(index + 1).padStart(2, '0')}</b>
          <span>{location(sheet, subject)}</span>
        </div>
        <h3>{subject.heading}</h3>
        <p>{subject.context}</p>
        {subject.point && <p>{position(subject)}</p>}
        <SubjectMedia clip={clip} sheet={sheet} item={subject} index={index} />
        {subject.guidance && (
          <p className="cp-tip">
            <strong>发起方</strong>
            {subject.guidance}
          </p>
        )}
      </div>
    </div>
  )
}

type Draft = { choice?: Answer['choice']; text: string }
const top = () => window.scrollTo({ top: 0, behavior: 'instant' })
export function Feedback({ exit }: { exit?: () => void }) {
  const [sheet, open] = useState<RequestSheet>()
  const [clip, attach] = useState<Clip>()
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url)
    },
    [clip],
  )
  const [demo, setDemo] = useState(false)
  const [pane, toggle] = useState<'reply' | 'merge'>('reply')
  const [by, name] = useState('')
  const [draft, update] = useState<Draft[]>([])
  const [replies, collect] = useState<Reply[]>([])
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [status, notify] = useState('')
  const [dialog, ask] = useState<'leave' | 'reset' | 'help' | ''>('')
  const [pending, save] = useState(false)
  const [filter, narrow] = useState<'all' | 'talk' | 'missing'>('all')
  const [removed, remove] = useState<Reply>()
  const source = useRef<HTMLInputElement>(null),
    files = useRef<HTMLInputElement>(null)
  const responded = draft.filter((d) => !!d.choice).length
  const unclassified = draft.some((d) => !d.choice && d.text.trim())
  const rows = sheet ? summarizeReplies(sheet, replies) : []
  const changes = rows.filter((r) => r.state === 'change').length
  const conflicts = rows.filter((r) => r.state === 'talk').length
  const missing = rows.filter((r) => r.state === 'missing').length
  const sub = sheet && replies.length ? replySRT(sheet, replies) : ''
  const dirty = pending || replies.length > 0
  const summary = pane === 'merge'
  useEffect(() => {
    document.title = '客户核对 · 帧契 CutPact'
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    if (dirty) window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function reset() {
    open(undefined)
    attach(undefined)
    setDemo(false)
    name('')
    update([])
    collect([])
    toggle('reply')
    save(false)
    ask('')
    fail('')
    notify('')
    narrow('all')
    remove(undefined)
    top()
  }
  async function start(file?: File) {
    if (busy) return
    wait(true)
    fail('')
    notify('')
    try {
      const s = file ? await parseSheet(await readExchange(file, 'request')) : await example()
      open(s)
      setDemo(!file)
      update(s.items.map(() => ({ text: '' })))
      top()
    } catch (e) {
      fail(fallback(e))
    } finally {
      wait(false)
    }
  }
  async function merge(list: File[]) {
    if (!sheet || busy || !list.length) return
    wait(true)
    fail('')
    notify('')
    try {
      if (list.length + replies.length > limits.people) throw Error('每份核对单最多汇总 12 份回复。')
      let next = replies
      // All-or-nothing import. Do not apply half a selection when any reply belongs to another cut.
      for (const [index, file] of list.entries()) {
        try {
          next = addReply(sheet, next, parseReply(sheet, await readExchange(file, 'reply')))
        } catch (e) {
          throw Error((list.length > 1 ? '第 ' + (index + 1) + ' 个文件有问题。' : '') + fallback(e))
        }
      }
      collect(next)
      narrow('all')
      notify('已添加 ' + list.length + ' 份回复。代号未经身份核验。')
    } catch (e) {
      fail('本次没有添加回复。' + fallback(e))
    } finally {
      wait(false)
    }
  }
  function amend(i: number, value: Partial<Draft>) {
    update(draft.map((d, j) => (j === i ? { ...d, ...value } : d)))
    save(true)
    notify('')
    fail('')
  }
  function finish() {
    if (!sheet) return
    try {
      if (unclassified) throw Error('有留言还没选择意见。可以选「需要讨论」，或清空这条留言。')
      if (!responded) throw Error('请至少回复一项。没有把握可以选「需要讨论」。')
      const answers = draft.flatMap((d, i) => (d.choice ? [{ item: i, choice: d.choice, text: d.text }] : []))
      const r = makeReply(sheet, by, answers)
      showJSON(sheet, r)
      save(false)
      fail('')
      notify('已生成 ' + responded + ' 项回复。请把下载的回复文件发回给发起人。')
    } catch (e) {
      fail(fallback(e))
    }
  }
  function switchTo(v: 'merge' | 'reply') {
    toggle(v)
    fail('')
    notify('')
    narrow('all')
  }
  function leave() {
    if (dirty) ask('leave')
    else if (exit) exit()
    else reset()
  }
  const message = (
    <>
      {error && <ErrorLine text={error} />}
      {status && (
        <p role="status" className="cp-success">
          <Check size={16} />
          {status}
        </p>
      )}
    </>
  )
  return (
    <div
      className="qc cp-feedback"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (busy) return
        const list = [...e.dataTransfer.files]
        if (!sheet && list.length === 1) void start(list[0])
        else if (sheet && summary) void merge(list)
        else fail(sheet ? '请切换到「汇总回复」再添加回复文件。' : '一次请选择一份核对单。')
      }}
    >
      <input
        hidden
        aria-label="选择核对单文件"
        type="file"
        ref={source}
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void start(file)
        }}
      />
      <input
        hidden
        aria-label="选择回复文件"
        type="file"
        ref={files}
        multiple
        accept=".json,application/json"
        onChange={(e) => {
          const list = Array.from(e.target.files || [])
          e.target.value = ''
          void merge(list)
        }}
      />
      <header className="cp-head">
        <div>
          <button
            onClick={leave}
            disabled={busy}
            className="logoBtn"
            aria-label={exit ? '返回帧契首页' : '返回核对单首页'}
          >
            <Brand />
          </button>
          <div>
            <button className="cp-text" onClick={() => ask('help')}>
              <CircleHelp size={16} />
              怎样使用
            </button>
            <button disabled={busy} className="cp-text" onClick={leave}>
              <ArrowLeft size={15} />
              {exit ? '本机快检' : '核对单首页'}
            </button>
          </div>
        </div>
      </header>
      {!sheet ? (
        <main className="cp-start">
          <div className="cp-banner">
            <div className="cp-caption">
              <MessagesSquare size={17} />
              客户核对
            </div>
            <h1>
              对着时间点，
              <br />
              把修改意见说清楚。
            </h1>
            <p>打开对方发来的核对单，逐条留下意见。发起人可以把多份回复放在一起，先看哪些地方还有分歧。</p>
            <div className="cp-btns">
              <button className="btn primary" disabled={busy} onClick={() => source.current?.click()}>
                <Upload size={17} />
                打开核对单
              </button>
              <button className="btn" disabled={busy} onClick={() => void start()}>
                {busy ? (
                  <Spin text="正在读取" />
                ) : (
                  <>
                    <FileText size={17} />
                    试用示例单
                  </>
                )}
              </button>
            </div>
            {message}
            <p className="cp-lock">
              <LockKeyhole size={15} />
              无需登录。文件只在本页读取，关闭后不保存。
            </p>
          </div>
          <section className="cp-preview" aria-label="示意图，虚构意见">
            <div className="cp-row">
              <span>第 1 版　/　虚构示例</span>
              <span>00:05.25</span>
            </div>
            <h2>画面 59 元，口播 39 元</h2>
            <div className="cp-mock">
              <span>品牌方</span>
              <b>请修改</b>
              <p>按商单改为 39 元，口播保留。</p>
            </div>
            <div className="cp-mock">
              <span>制片</span>
              <b>保留现状</b>
              <p>先确认我们拿到的是不是同一款商品。</p>
            </div>
            <div className="cp-flag">
              <MessagesSquare size={17} />
              两份意见有分歧，需讨论
            </div>
          </section>
          <div className="cp-bottom">
            <div>
              <b>我是复核人</b>
              <p>选择文件名以 request.json 结尾的核对单，下载回复后自行发回。</p>
            </div>
            <div>
              <b>我在收集意见</b>
              <p>打开自己保留的同一份核对单，切到「汇总回复」，添加收到的回复文件。</p>
            </div>
          </div>
        </main>
      ) : (
        <main className="cp-sheet">
          <div className="cp-title">
            <div>
              <div className="cp-caption">
                {demo ? '虚构示例 · ' : ''}第 {sheet.version} 版　/　单号 {sheetCode(sheet)}
              </div>
              <h1>
                客户核对单 <small>{sheet.items.length} 项</small>
              </h1>
            </div>
            <button className="cp-text" disabled={busy} onClick={() => (dirty ? ask('reset') : reset())}>
              <ArrowLeft size={15} />
              换一份核对单
            </button>
          </div>
          <div className="cp-switch" role="group" aria-label="核对模式">
            <button onClick={() => switchTo('reply')} disabled={busy} aria-pressed={!summary}>
              <PenLine size={16} />
              逐项回复
            </button>
            <button onClick={() => switchTo('merge')} disabled={busy} aria-pressed={summary}>
              <MessagesSquare size={17} />
              汇总回复{replies.length ? ' · ' + replies.length : ''}
            </button>
          </div>
          {sheet.media && <AttachSource key={sheet.issue} sheet={sheet} clip={clip} attach={attach} />}
          <div className="cp-layout">
            <aside>
              {!summary ? (
                <>
                  <h2>我的回复</h2>
                  <p>先填一个代号，让对方能区分你的意见。</p>
                  <label className="cp-name">
                    复核人代号
                    <input
                      placeholder="例如，品牌 A"
                      value={by}
                      maxLength={limits.by}
                      onChange={(e) => {
                        name(e.target.value)
                        save(true)
                        fail('')
                        notify('')
                      }}
                    />
                  </label>
                  <div className="cp-row">
                    <span>已回答</span>
                    <strong>
                      {responded} / {sheet.items.length}
                    </strong>
                  </div>
                  <progress aria-label="回复进度" max={draft.length} value={responded} />
                  <button className="btn primary" onClick={finish}>
                    <Download size={17} />
                    下载我的回复
                  </button>
                  <p>只含单号校验信息、代号和已答项的选择与留言，不附图片。请自行把文件发回。</p>
                  {unclassified && <p className="cp-hint">有留言尚未选择意见。</p>}
                </>
              ) : (
                <>
                  <h2>收回的意见</h2>
                  <p>将对方发来的回复 JSON 拖入页面，也可一次选择多份。一次最多 12 人。</p>
                  <button className="btn primary" disabled={busy} onClick={() => files.current?.click()}>
                    <Plus size={17} />
                    添加回复文件
                  </button>
                  {demo && !replies.length && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => {
                        collect(sampleResponses(sheet))
                        fail('')
                        narrow('all')
                        notify('已载入两份虚构回复，分歧会单独标出。')
                      }}
                    >
                      <MessagesSquare size={16} />
                      载入两份示例回复
                    </button>
                  )}
                  {replies.length > 0 && (
                    <>
                      <div className="cp-people">
                        {replies.map((r) => (
                          <div key={r.by}>
                            <span>
                              {r.by}
                              <small>
                                {r.answers.length} / {sheet.items.length} 项
                              </small>
                            </span>
                            <button
                              disabled={busy}
                              aria-label={'移除 ' + r.by + ' 的回复'}
                              className="icon"
                              onClick={() => remove(r)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          download(
                            summaryText(sheet, replies),
                            filePrefix(sheet) + '-summary.txt',
                            'text/plain;charset=utf-8',
                          )
                        }
                      >
                        <FileText size={16} />
                        下载意见汇总
                      </button>
                      {!sheet.poster && (
                        <button
                          className="btn"
                          disabled={!sub || busy}
                          onClick={() =>
                            download(
                              '\ufeff' + sub,
                              filePrefix(sheet) + '-feedback.srt',
                              'application/x-subrip;charset=utf-8',
                            )
                          }
                        >
                          <Captions size={17} />
                          剪辑参考轨 · SRT
                        </button>
                      )}
                      <p>只统计已导入的 {replies.length} 份回复。未收到的意见不视为同意。</p>
                      {!sheet.poster && <p>参考轨省去一致建议保留的条目，交片前请关闭。</p>}
                    </>
                  )}
                </>
              )}
              {message}
              <div className="cp-meta">
                <ShieldCheck size={15} />
                代号由填写人提供。回复不能证明身份，也不会改变原审片结论。
              </div>
              <button className="cp-text" onClick={() => saveRequest(sheet)}>
                <FileJson size={15} />
                下载本单原件
              </button>
            </aside>
            <section aria-label={summary ? '各项回复汇总' : '逐条回复'} className="cp-list">
              {summary && replies.length > 0 && (
                <div className="cp-filter">
                  <button aria-pressed={filter === 'all'} onClick={() => narrow('all')}>
                    全部 {sheet.items.length}
                  </button>
                  <button aria-pressed={filter === 'talk'} onClick={() => narrow('talk')}>
                    需讨论 {conflicts}
                  </button>
                  <button aria-pressed={filter === 'missing'} onClick={() => narrow('missing')}>
                    待补充 {missing}
                  </button>
                  <span>建议修改 {changes} 项</span>
                </div>
              )}
              {summary && !replies.length && (
                <div className="cp-empty">
                  <Inbox size={33} />
                  <h2>还没有收到回复</h2>
                  <p>请添加同一份核对单的回复。即使素材相同，重新生成也会产生不同单号。</p>
                </div>
              )}
              {summary && replies.length > 0 && filter !== 'all' && !rows.some((r) => r.state === filter) && (
                <div className="cp-empty">没有符合这一条件的核对项。</div>
              )}
              {rows.map(({ subject, index: i, notes, state }) => {
                const entry = draft[i]
                if (summary && (!replies.length || (filter !== 'all' && state !== filter))) return null
                return (
                  <article className="cp-item" key={i}>
                    <Evidence sheet={sheet} subject={subject} index={i} clip={clip} />
                    {!summary ? (
                      <div className="cp-response">
                        <div role="group" aria-label={'第 ' + (i + 1) + ' 项意见'}>
                          {keys.map((k) => (
                            <button
                              key={k}
                              aria-pressed={entry.choice === k}
                              onClick={() => amend(i, { choice: k })}
                            >
                              {entry.choice === k && <Check size={14} />}
                              {choices[k]}
                            </button>
                          ))}
                          {entry.choice && (
                            <button
                              className="cp-text"
                              onClick={() => amend(i, { choice: undefined })}
                              aria-label={'清除第 ' + (i + 1) + ' 项选择'}
                            >
                              <X size={15} />
                            </button>
                          )}
                        </div>
                        <label>
                          补充说明
                          <span>
                            选填 · {entry.text.length}/{limits.text}
                          </span>
                          <textarea
                            aria-label={'第 ' + (i + 1) + ' 项补充说明'}
                            rows={2}
                            maxLength={limits.text}
                            value={entry.text}
                            placeholder="例如，改画面价格，口播保持不变"
                            onChange={(e) => amend(i, { text: e.target.value })}
                          />
                        </label>
                      </div>
                    ) : (
                      <div className="cp-answers">
                        <strong className={'cp-state ' + state}>{outcomes[state]}</strong>
                        {notes.map((n) => (
                          <div key={n.by}>
                            <b>{n.by}</b>
                            <span>{n.answer ? choices[n.answer.choice] : '未回复'}</span>
                            {n.answer?.text && <p>{n.answer.text}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })}
              {!summary && (
                <div className="cp-tail">
                  <span>
                    已回答 {responded} / {sheet.items.length} 项
                  </span>
                  <button
                    className="btn"
                    onClick={() => {
                      top()
                      document.querySelector<HTMLInputElement>('.cp-name input')?.focus({ preventScroll: true })
                    }}
                  >
                    回到下载区
                    <ArrowRight size={16} />
                  </button>
                </div>
              )}
            </section>
          </div>
        </main>
      )}
      {removed && (
        <Modal title="移除这份回复？" onClose={() => remove(undefined)}>
          <div className="cp-send">
            <p>将从本次汇总移除「{removed.by}」。本地原文件不受影响。</p>
            <div className="cp-btns">
              <button className="btn" onClick={() => remove(undefined)}>
                取消
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  collect(replies.filter((r) => r !== removed))
                  remove(undefined)
                  narrow('all')
                  notify('已移除该回复。')
                  fail('')
                }}
              >
                确认移除
              </button>
            </div>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title="怎样收发意见" onClose={() => ask('')}>
          <div className="cp-send">
            <ol>
              <li>
                在本机快检结果页点「导出清单 →
                生成客户核对单」，逐项选择可分享的内容。请先检查是否带有客户信息。
              </li>
              <li>自己保留同一份原件，将核对单 JSON 和说明转给复核人。不要为每个人重新导出。</li>
              <li>复核人打开核对单，选「逐项回复」，填写代号、选择并下载回复。未选的条目保持未回复状态。</li>
              <li>
                发起人打开原核对单，点「汇总回复」。发生分歧时保留所有人的意见。没有回复的人不会自动加入统计。
              </li>
            </ol>
            <p>核对单和回复是可编辑的数据文件，不能用作身份或批准证明。请只处理来源可信、已获授权的内容。</p>
          </div>
        </Modal>
      )}
      {(dialog === 'reset' || dialog === 'leave') && (
        <Modal title="离开当前核对单？" onClose={() => ask('')}>
          <div className="cp-send">
            <p>当前回复与汇总只保留在本页。离开前请确认需要保留的文件已下载。</p>
            <div className="cp-btns">
              <button className="btn" onClick={() => ask('')}>
                继续核对
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const away = dialog === 'leave'
                  reset()
                  if (away) exit?.()
                }}
              >
                离开并清除
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
