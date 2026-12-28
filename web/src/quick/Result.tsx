import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Check as CheckIcon,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  FileDown,
  Focus,
  Frame,
  Image as ImageIcon,
  MessageSquareText,
  Pause,
  Play,
  Search,
  SlidersHorizontal,
  Subtitles,
  Video,
  X,
} from 'lucide-react'
import { Modal, Spin } from '../ui'
import { timeOf } from './media'
import { bucket, compact, decision, difference, emptyMark, evidence, sources } from './verdict'
import type { Check, Citation, Origin } from './verdict'
import type { Clip, Frame as Photo, Mark, Marks, Pin, Session } from './types'
import { Export } from './Export'
import { Pinboard } from './Pinboard'

import type { Prior } from './ticket'
const glyph = { screen: ImageIcon, voice: AudioLines, captions: Subtitles }
function CitationIcon({ kind }: { kind: Origin }) {
  const Icon = glyph[kind]
  return <Icon size={15} />
}
const timeLabel = (r: Session, t: number) => (r.poster ? '封面' : timeOf(t))
const key = (p: Citation) => p.kind + '|' + p.at + '|' + p.text + '|' + p.box
const nearby = (frames: Photo[], t: number) =>
  frames.reduce((a, b) => (Math.abs(b.time - t) < Math.abs(a.time - t) ? b : a))

function changeNotes(previous: Prior | undefined, checks: Check[], session: Session) {
  if (!previous) return []
  const { fresh, cleared, remaining } = difference(previous.checks, checks)
  const lines = [
    '与第 ' +
      previous.version +
      ' 版相比，' +
      cleared.length +
      ' 项不再提示，新增 ' +
      fresh.length +
      ' 项，仍需核对 ' +
      remaining.length +
      ' 项。',
  ]
  if (fresh.length) lines.push('新增 · ' + fresh.map((c) => c.title).join('、'))
  if (remaining.length) lines.push('仍需核对 · ' + remaining.map((c) => c.title).join('、'))
  if (cleared.length)
    lines.push(
      '本次不再提示 · ' + cleared.map((c) => previous.checks.find((x) => x.id === c.id)?.title).join('、'),
    )
  if (
    previous.hadCaptions !== session.cues.some((c) => c.source === 'captions') ||
    previous.hadVoice !== session.cues.some((c) => c.source === 'voice')
  )
    lines.push('两版实际读到的口播或字幕范围不同，不能直接判断已经改好。')
  if (previous.checks.some((c) => c.id === 'price') && !checks.some((c) => c.id === 'price')) {
    lines.push('本次没有读到上版的金额线索。请亲自核对，不能据此判断已经改好。')
  }
  const follow = (previous.manual || [])
    .map((id) => previous.checks.find((row) => row.id === id)?.title)
    .filter(Boolean)
  if (follow.length) lines.push('上次人工要求修改，请单独验收 · ' + follow.join('、'))
  if (previous.imported) lines.push('上版状态来自导入的复查单，未核验上版原片或文件来源。')
  return lines
}

function TextSearch({
  session,
  close,
  open,
}: {
  session: Session
  close: () => void
  open: (p: Citation) => void
}) {
  const [text, find] = useState('')
  const [filter, set] = useState<Origin | 'all'>('all')
  const all = evidence(session).sort((a, b) => a.at - b.at)
  const lines = all.filter(
    (p) => (filter === 'all' || filter === p.kind) && compact(p.text).includes(compact(text)),
  )
  return (
    <Modal title="查找原文" onClose={close} wide>
      <div className="qc-search">
        <label>
          <Search size={16} />
          <input
            placeholder="输入商品名、价格或要找的字"
            aria-label="搜索转写与画面文字"
            type="search"
            autoComplete="off"
            spellCheck={false}
            value={text}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <div className="qc-row">
          {(['all', 'screen', 'voice', 'captions'] as const).map((id) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => set(id)}>
              {id === 'all' ? '全部' : sources[id]}
            </button>
          ))}
          <span>{lines.length} 条</span>
        </div>
        <div className="qc-search-list">
          {lines.map((p, i) => (
            <button
              key={i}
              onClick={() => {
                close()
                open(p)
              }}
            >
              <CitationIcon kind={p.kind} />
              <time>{timeLabel(session, p.at)}</time>
              <span>{p.text}</span>
              <ChevronRight size={15} />
            </button>
          ))}
          {!lines.length && <p>未找到相关文字。识别可能遗漏内容，可直接回到原片查看。</p>}
        </div>
      </div>
    </Modal>
  )
}

type Props = {
  clip: Clip
  session: Session
  checks: Check[]
  marks: Marks
  version: number
  update: (m: Marks) => void
  pins: Pin[]
  setPins: (v: Pin[]) => void
  previous?: Prior
  demo: number
  back: () => void
  next: () => void
  nextDemo: () => void
  reset: () => void
  notify: (message: string) => void
  add: (at: number) => Promise<Photo | undefined>
  adding: boolean
  stop: () => void
}
export function Result({
  clip,
  session: r,
  version,
  checks,
  marks,
  update,
  pins,
  setPins,
  previous,
  demo,
  back,
  next,
  nextDemo,
  reset,
  notify,
  add,
  adding,
  stop,
}: Props) {
  const [id, select] = useState(checks[0].id)
  const [focus, setFocus] = useState<Citation | undefined>(checks[0].proof[0])
  const [at, move] = useState(checks[0].anchor)
  const [playing, toggle] = useState(false)
  const [dialog, show] = useState<'export' | 'search' | ''>('')
  const [kind, setFilter] = useState<'all' | 'attention' | 'pending'>('all')
  const [showBox, boxes] = useState(true)
  const player = useRef<HTMLVideoElement>(null)
  const screen = useRef<HTMLElement>(null)
  const clamped = useRef<number | undefined>(undefined)
  const selected = checks.find((c) => c.id === id) || checks[0]
  const change = changeNotes(previous, checks, r)
  const data = { session: r, checks, marks, version, change, pins }
  const risks = checks.filter((c) => c.state !== 'observed').length
  const pending = checks.filter(
    (c) => c.state !== 'observed' && (!marks[c.id] || marks[c.id].decision === 'pending'),
  ).length
  const mark = marks[selected.id] || emptyMark
  const amend = (v: Partial<Mark>) => update({ ...marks, [selected.id]: { ...mark, ...v } })
  const current = nearby(r.frames, at)
  const box = focus?.box
  const video = player.current
  const pictures = r.frames.filter((f) => f.reason === '手动补查').length
  const visible = checks.filter(
    (c) =>
      kind === 'all' ||
      (c.state !== 'observed' && (kind === 'attention' || (marks[c.id]?.decision ?? 'pending') === 'pending')),
  )
  const label = (p: Citation) => timeLabel(r, p.at)
  const pause = () => {
    player.current?.pause()
    clamped.current = undefined
    toggle(false)
  }
  const goTo = (t: number, p?: Citation, play = false, fromList = false) => {
    pause()
    const el = player.current
    setFocus(p)
    move(t)
    boxes(true)
    if (el) {
      el.currentTime = play ? Math.max(0, t - 0.12) : t
      if (play) {
        clamped.current = Math.min(clip.duration, (p?.until || t + 2.1) + 0.12)
        void el.play().catch((e: Error) => {
          if (e.name !== 'AbortError') notify('未能播放，请用原片上的播放按钮重试。')
        })
      }
    }
    if (fromList && window.innerWidth < 890)
      screen.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  useEffect(() => {
    const target = player.current
    if (!target) return
    const init = () => {
      target.currentTime = checks[0].anchor
    }
    if (target.readyState >= 1) init()
    else target.addEventListener('loadedmetadata', init, { once: true })
    return () => target.removeEventListener('loadedmetadata', init)
  }, [])
  const choose = (c: Check, scroll = false) => {
    select(c.id)
    goTo(c.anchor, c.proof[0], false, scroll)
  }
  const browse = (p: Citation) => goTo(p.at, p, p.kind !== 'screen', true)
  const open = (type: 'export' | 'search') => {
    pause()
    show(type)
  }
  const seekFrame = (f: Photo) => goTo(f.time, undefined, false, false)
  const high =
    !!focus && focus.kind === 'screen' && box && showBox && !playing && Math.abs(at - focus.at) < 0.08
  const headline = risks ? risks + ' 项值得回看' : '本轮没有发现明显差异'
  const nextOpen = checks.find(
    (c) =>
      c.id !== selected.id && c.state !== 'observed' && (!marks[c.id] || marks[c.id].decision === 'pending'),
  )
  return (
    <main className="qc-task qc-result">
      <div className="qc-result-nav">
        <button className="qc-back" onClick={back} disabled={adding}>
          <ArrowLeft size={15} />
          检查设置
        </button>
        <button className="quiet" onClick={reset} disabled={adding}>
          结束本次检查
          <X size={14} />
        </button>
      </div>
      <div className="qc-heading">
        <div>
          <div className="qc-kicker">
            <b>第 {version} 版</b>
            <span>{clip.file.name}</span>
          </div>
          <h1>{headline}</h1>
          <p>
            {r.poster
              ? '检查了 1 张封面'
              : '抽查 ' +
                r.frames.length +
                ' 帧 · ' +
                r.cues.filter((c) => c.source === 'voice').length +
                ' 段口播 · ' +
                r.cues.filter((c) => c.source === 'captions').length +
                ' 条字幕'}{' '}
            · {pending} 项待复核
          </p>
        </div>
        <div className="qc-buttons">
          <button className="btn" onClick={() => open('search')}>
            <Search size={16} />
            查找原文
          </button>
          <button className="btn primary" onClick={() => open('export')} disabled={adding}>
            <FileDown size={17} />
            导出清单
          </button>
        </div>
      </div>
      {previous && (
        <details className="qc-changes" open>
          <summary>
            <Clapperboard size={16} />
            {change[0]}
            <ChevronDown size={16} />
          </summary>
          {change.slice(1).map((s) => (
            <p key={s}>{s}</p>
          ))}
          <small>仅对比同一要求下的抽查结果，请确认原片。</small>
        </details>
      )}
      {r.warnings.length > 0 && (
        <div className="qc-warnings" role="status">
          {r.warnings.map((s) => (
            <p key={s}>
              <CircleAlert size={16} />
              {s}
            </p>
          ))}
        </div>
      )}
      <div className="qc-work">
        <section className="qc-player" ref={screen} aria-label="原片与抽帧">
          <div className="qc-player-top">
            <span>
              <Frame size={15} />
              {r.poster ? '原始封面' : '原片定位'}
            </span>
            <time>
              {timeLabel(r, at)}
              {!r.poster && ' / ' + timeOf(r.duration)}
            </time>
          </div>
          <div className="qc-surface">
            <div
              className="qc-canvas"
              style={{
                aspectRatio: clip.width + '/' + clip.height,
                width: 'min(100cqw, ' + (100 * clip.width) / clip.height + 'cqh)',
              }}
            >
              {r.poster ? (
                <img src={clip.url} alt="封面原图" />
              ) : (
                <video
                  ref={player}
                  src={clip.url}
                  playsInline
                  preload="auto"
                  aria-label="查看原片"
                  controls
                  onPause={() => toggle(false)}
                  onPlay={() => toggle(true)}
                  onSeeking={(e) => move(e.currentTarget.currentTime)}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime
                    move(t)
                    if (clamped.current !== undefined && t >= clamped.current) pause()
                  }}
                />
              )}
              {high && (
                <span
                  className="qc-box"
                  style={{
                    left: box[0] * 100 + '%',
                    top: box[1] * 100 + '%',
                    width: (box[2] - box[0]) * 100 + '%',
                    height: (box[3] - box[1]) * 100 + '%',
                  }}
                />
              )}
            </div>
          </div>
          <div className="qc-transport">
            {!r.poster && (
              <button className="btn" onClick={() => (playing ? pause() : goTo(at, focus, true))}>
                {playing ? <Pause size={15} /> : <Play size={15} />}
                {playing ? '暂停' : '播放片段'}
              </button>
            )}
            {box && (
              <button className="quiet" aria-pressed={showBox} onClick={() => boxes(!showBox)}>
                <Focus size={15} />
                {showBox ? '隐藏识别框' : '显示识别框'}
              </button>
            )}
            {!r.poster &&
              (adding ? (
                <button onClick={stop} className="quiet">
                  <Spin text="取消补查" />
                </button>
              ) : (
                <button
                  className="quiet"
                  disabled={pictures >= 8}
                  onClick={async () => {
                    pause()
                    const time = video?.currentTime ?? at
                    if (r.frames.some((f) => Math.abs(f.time - time) < 0.019)) {
                      notify('该时刻已识别，可以在下方查看文字。')
                      return
                    }
                    const added = await add(time)
                    if (added) seekFrame(added)
                  }}
                >
                  <ScanIcon />
                  {pictures >= 8 ? '已补查 8 帧' : '补查当前画面'}
                </button>
              ))}
          </div>
          {!r.poster && (
            <div className="qc-film">
              {r.frames.map((f) => (
                <button
                  key={f.time}
                  className={f === current ? 'here' : ''}
                  title={f.reason}
                  aria-label={f.reason + ' ' + timeOf(f.time)}
                  onClick={() => seekFrame(f)}
                >
                  <img src={f.thumb} alt="" />
                  <time>{timeOf(f.time).slice(0, 5)}</time>
                </button>
              ))}
            </div>
          )}
          <Pinboard
            pins={pins}
            setPins={setPins}
            clip={clip}
            pause={pause}
            seek={(t) => goTo(t)}
            getMedia={() =>
              player.current || screen.current?.querySelector<HTMLImageElement>('.qc-canvas img') || null
            }
            notify={notify}
            disabled={adding || !!dialog}
          />
          <details className="qc-readings">
            <summary>
              <span>
                <ImageIcon size={15} />
                {r.poster ? '封面文字' : '附近抽帧 · ' + timeOf(current.time) + ' · ' + current.reason}
              </span>
              <ChevronDown size={15} />
            </summary>
            <div>
              {current.lines.map((l, i) => (
                <button key={i} onClick={() => browse({ kind: 'screen', at: current.time, ...l })}>
                  {l.text}
                </button>
              ))}
              {!current.lines.length && <p>这一帧未读到明确文字。</p>}
            </div>
          </details>
        </section>
        <section className="qc-ledger" aria-label="核对条目">
          <div className="qc-row">
            {(
              [
                ['all', '全部', checks.length],
                ['attention', '需回看', risks],
                ['pending', '待复核', pending],
              ] as const
            ).map(([type, text, n]) => (
              <button key={type} onClick={() => setFilter(type)} aria-pressed={kind === type}>
                {text} {n}
              </button>
            ))}
          </div>
          {visible.map((c) => {
            const expanded = c.id === selected.id
            const item = marks[c.id] || emptyMark
            return (
              <article key={c.id} className={'qc-check ' + c.state + (expanded ? ' open' : '')}>
                <button className="qc-check-top" onClick={() => choose(c)} aria-expanded={expanded}>
                  <span className="qc-glyph">
                    {c.state === 'observed' ? <CheckIcon size={16} /> : <CircleAlert size={16} />}
                  </span>
                  <span>
                    <strong>{c.title}</strong>
                    <small>
                      {bucket[c.state]}
                      {c.proof.length > 0 ? ' · ' + c.proof.length + ' 条依据' : ''}
                      {item.decision !== 'pending' ? ' · ' + decision[item.decision] : ''}
                    </small>
                  </span>
                  {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </button>
                {expanded && (
                  <div className="qc-body">
                    <p>{c.detail}</p>
                    <div className="qc-proofs">
                      {c.proof.slice(0, 5).map((p, i) => (
                        <button
                          key={i}
                          aria-pressed={focus !== undefined && key(focus) === key(p)}
                          onClick={() => browse(p)}
                        >
                          <span>
                            <CitationIcon kind={p.kind} />
                            {sources[p.kind]}
                          </span>
                          <b>{p.text}</b>
                          <time>{label(p)}</time>
                          {p.kind === 'screen' ? <Focus size={14} /> : <Play size={14} />}
                        </button>
                      ))}
                      {c.proof.length > 5 && (
                        <button onClick={() => open('search')}>
                          查找其余原文 <ArrowRight size={14} />
                        </button>
                      )}
                      {!c.proof.length && !r.poster && (
                        <button onClick={() => goTo(c.anchor, undefined, false, true)}>
                          <Video size={16} />
                          查看对应时段 <time>{timeOf(c.anchor)}</time>
                        </button>
                      )}
                    </div>
                    <p className="qc-advice">{c.tip}</p>
                    <div className="qc-mark">
                      <div>
                        <span>
                          <MessageSquareText size={14} />
                          我的判断
                        </span>
                        {(['pending', 'fix', 'dismiss'] as const).map((d) => (
                          <button
                            key={d}
                            onClick={() => amend({ decision: d })}
                            aria-pressed={mark.decision === d}
                          >
                            {decision[d]}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        maxLength={500}
                        aria-label="复核意见"
                        value={mark.note}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder="给剪辑师留句话（选填）"
                        onChange={(e) => amend({ note: e.target.value })}
                      />
                      {nextOpen && (
                        <button className="quiet" onClick={() => choose(nextOpen)}>
                          下一项待复核
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            )
          })}
          {!visible.length && (
            <div className="qc-none">
              这个筛选下没有条目。
              <button className="quiet" onClick={() => setFilter('all')}>
                查看全部
              </button>
            </div>
          )}
        </section>
      </div>
      <div className="qc-follow">
        <div>
          <h2>收到改稿了？</h2>
          <p>沿用本次要求，核对下一版有哪些变化。切换前请保存本版草稿或报告。</p>
        </div>
        <div className="qc-buttons">
          {demo > 0 && demo < 3 && (
            <button className="btn" onClick={nextDemo} disabled={adding}>
              用样片 V{demo + 1} 复查
            </button>
          )}
          <button className="btn primary" onClick={next} disabled={adding}>
            选择下一版
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
      <details className="qc-audit">
        <summary>
          <SlidersHorizontal size={15} />
          本次如何检查
          <ChevronDown size={15} />
        </summary>
        <p>
          {r.poster
            ? '检查单张封面。'
            : (r.scanMode === 'sequential'
                ? '已按时间戳逐帧浏览变化，从 '
                : r.scanMode === 'fallback'
                  ? '已退回密集时间点扫描，从 '
                  : '按时间抽查，从 ') +
              r.sampleCount +
              ' 个候选时刻中挑选画面，结合短时变化、时间覆盖与金额时段补查，另有 ' +
              pictures +
              ' 帧人工补查。'}
          初次处理用时 {r.took.toFixed(1)} 秒，包含启动及必要下载。
        </p>
        <p>
          文字由 PP-OCRv4 识别。
          {!r.poster && (r.spec.voice ? '普通话转写使用 Zipformer CTC INT8。' : '本次未启用普通话转写。')}
          金额、关键词与指定时间窗由本机规则核对。识别可能漏掉小字、短暂贴片、同音字及否定词。本记录不能代替人工验收。
        </p>
      </details>
      {dialog === 'search' && <TextSearch session={r} close={() => show('')} open={browse} />}
      {dialog === 'export' && <Export data={data} file={clip.file} close={() => show('')} />}
    </main>
  )
}
function ScanIcon() {
  return <Frame size={15} />
}
