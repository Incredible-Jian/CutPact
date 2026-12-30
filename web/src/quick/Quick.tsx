import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  HardDrive,
  LockKeyhole,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { Brand, ErrorLine, GitHub, Modal, useNotice } from '../ui'
import { repo } from '../service'
import { addFrame, analyze, cacheStatus, clearCache, explain, supported } from './analyze'
import { ACCEPT, inspect } from './media'
import { checkSession, demoBrief, emptyBrief, retainMarks, validate } from './verdict'
import { Landing } from './Landing'
import { Feedback } from './Feedback'
import { Progress, Setup } from './Setup'
import { Result } from './Result'
import type { Prior } from './ticket'
import { restoreMarks, restorePins } from './work'
import type { Work } from './work'
import { loadSample, portable } from './source'
import type { Brief, Clip, Cue, Frame, Marks, Phase, Pin, Session } from './types'
import './quick.css'

type Dialog = '' | 'privacy' | 'exit' | 'next' | 'demo'
type Mode = 'home' | 'setup' | 'run' | 'result'
const initial: Phase = { label: '准备本机检查', detail: '正在读取素材', value: 0 }
const top = () => window.scrollTo({ top: 0, behavior: 'instant' })
export function Quick() {
  const [mode, setMode] = useState<Mode>('home')
  const [feedback, setFeedback] = useState(() => location.hash === '#feedback')
  const feedbackMode = (value: boolean) => {
    setFeedback(value)
    history.replaceState(null, '', value ? '#feedback' : '#check')
    if (!value) document.title = '帧契 CutPact · 短视频本机快检'
    top()
  }
  const [clip, setClip] = useState<Clip>()
  const [demo, setDemo] = useState(0)
  const [brief, change] = useState<Brief>(emptyBrief)
  const [subs, sub] = useState<Cue[]>([])
  const [session, setSession] = useState<Session>()
  const [previous, compare] = useState<Prior>()
  const [work, resume] = useState<Work>()
  const version = work?.ticket.prior.version ?? (previous?.version || 0) + 1
  const [marks, mark] = useState<Marks>({})
  const [pins, setPins] = useState<Pin[]>([])
  const [phase, update] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [adding, append] = useState(false)
  const [failure, fail] = useState('')
  const [dialog, show] = useState<Dialog>('')
  const [drag, hover] = useState(false)
  const [cache, setCache] = useState({ vision: false, voice: false })
  const [notice, notify] = useNotice()
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const next = useRef(false)
  const depth = useRef(0)
  const checks = useMemo(() => (session ? checkSession(session) : []), [session])
  const home = mode === 'home'
  const touched = pins.length > 0 || Object.values(marks).some((v) => v.note.trim() || v.decision !== 'pending')
  const refresh = () => {
    if (!portable) void cacheStatus().then(setCache)
  }
  useEffect(() => {
    if (location.hash !== '#feedback') document.title = '帧契 CutPact · 短视频本机快检'
    refresh()
    return () => active.current?.abort()
  }, [])
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url)
    },
    [clip],
  )
  useEffect(() => {
    if (!touched && mode !== 'run') return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [touched, mode])
  function begin() {
    active.current?.abort()
    const control = new AbortController()
    active.current = control
    setBusy(true)
    fail('')
    return control.signal
  }
  function end(signal: AbortSignal) {
    if (signal !== active.current?.signal) return
    setBusy(false)
    append(false)
    active.current = null
    refresh()
  }
  function stop() {
    active.current?.abort()
    active.current = null
    setBusy(false)
    append(false)
    if (mode === 'run') setMode('setup')
    notify('已停止本机处理')
    refresh()
  }
  function reset() {
    active.current?.abort()
    active.current = null
    setBusy(false)
    append(false)
    setSession(undefined)
    compare(undefined)
    mark({})
    setPins([])
    resume(undefined)
    setClip(undefined)
    setDemo(0)
    change(emptyBrief)
    sub([])
    fail('')
    show('')
    setMode('home')
    top()
  }
  function exit() {
    if (home) return
    if (session || mode === 'run') show('exit')
    else reset()
  }
  function pick(revise = false) {
    next.current = revise
    if (input.current) {
      input.current.accept =
        (revise || previous) && clip
          ? clip.poster
            ? 'image/jpeg,image/png'
            : 'video/mp4,video/webm,video/quicktime,.mov,.m4v'
          : ACCEPT
      input.current.click()
    }
  }
  async function open(file: File | number, revision = false) {
    const signal = begin()
    try {
      const sample = typeof file === 'number' ? file : 0
      const selected = typeof file === 'number' ? await loadSample(file, signal) : file
      const checked = await inspect(selected, signal)
      if (signal.aborted) {
        URL.revokeObjectURL(checked.url)
        return
      }
      if ((revision || previous) && clip && clip.poster !== checked.poster) {
        URL.revokeObjectURL(checked.url)
        throw Error('对比时请使用同一类型的素材。需要更换类型时，先结束本次检查。')
      }
      if (revision && session) {
        compare({
          checks: checks.map(({ id, title, state }) => ({ id, title, state })),
          manual: checks.filter((row) => marks[row.id]?.decision === 'fix').map((row) => row.id),
          version,
          hadCaptions: session.cues.some((c) => c.source === 'captions'),
          hadVoice: session.cues.some((c) => c.source === 'voice'),
        })
        change(session.spec)
      } else if (!previous && (home || demo)) {
        change(sample ? demoBrief : emptyBrief)
      }
      resume(undefined)
      setClip(checked)
      setDemo(sample)
      sub([])
      setSession(undefined)
      mark({})
      setPins([])
      setMode('setup')
      top()
    } catch (e) {
      if (!signal.aborted) {
        const s = explain(e, '无法读取这份素材，请重新选择。')
        if (mode === 'result') notify(s)
        else fail(s)
      }
    } finally {
      end(signal)
    }
  }
  function another(sample: boolean) {
    if (touched) show(sample ? 'demo' : 'next')
    else if (sample) void open(demo + 1, true)
    else pick(true)
  }
  async function start() {
    if (!clip || busy || validate(brief, clip.poster)) return
    const signal = begin()
    setMode('run')
    update(initial)
    top()
    try {
      const spec = clip.poster ? { ...brief, voice: false, intro: '', outro: '' } : brief
      const result = await analyze(clip, spec, subs, signal, update, work && !session ? work.extra : [])
      if (signal.aborted) return
      if (work && !session) {
        update({ label: '恢复本版草稿', detail: '重新对齐证据与批注位置', value: 1 })
        const prior = await restoreMarks(work, result, checkSession(result))
        const notes = await restorePins(clip, work, signal)
        if (signal.aborted) return
        result.warnings.push(...prior.warnings)
        setPins(notes)
        mark(prior.marks)
      }
      setSession(result)
      if (session) {
        const kept = retainMarks(marks, checks, checkSession(result))
        if (Object.keys(kept).length < Object.keys(marks).length)
          notify('有证据发生变化，对应条目需要重新复核。')
        mark(kept)
      }
      setMode('result')
      top()
    } catch (e) {
      if (!signal.aborted) {
        setMode('setup')
        fail(explain(e))
      }
    } finally {
      end(signal)
    }
  }
  async function supplement(at: number): Promise<Frame | undefined> {
    if (!clip || !session || busy) return
    const signal = begin()
    append(true)
    try {
      const frame = await addFrame(clip, at, signal, update)
      if (signal.aborted) return
      const frames = [...session.frames, frame].sort((a, b) => a.time - b.time)
      const warnings = session.warnings.filter((s) => !(frame.lines.length && s.startsWith('没有读到清晰')))
      if (frame.limited && !warnings.some((s) => s.includes('22 个')))
        warnings.push('部分画面文字密集，每帧最多检查 22 个文字区域。')
      const result = { ...session, frames, warnings }
      const kept = retainMarks(marks, checks, checkSession(result))
      mark(kept)
      setSession(result)
      notify(
        '补查读到 ' +
          frame.lines.length +
          ' 行文字。' +
          (Object.keys(kept).length < Object.keys(marks).length ? '证据变化的条目请重新复核。' : ''),
      )
      return frame
    } catch (e) {
      if (!signal.aborted) notify(explain(e))
    } finally {
      end(signal)
    }
  }
  const privacy = () => {
    refresh()
    show('privacy')
  }
  const ready = supported()
  if (feedback && home) return <Feedback exit={() => feedbackMode(false)} />
  return (
    <div
      className="qc"
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = home ? 'copy' : 'none'
      }}
      onDragEnter={(e) => {
        e.preventDefault()
        depth.current++
        if (home && e.dataTransfer.types.includes('Files')) hover(true)
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) hover(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        depth.current = 0
        hover(false)
        if (!home || busy) return
        const files = e.dataTransfer.files
        if (files.length === 1) void open(files[0])
        else fail('一次请选择一份素材。')
      }}
    >
      <input
        ref={input}
        aria-label="选择本机素材"
        hidden
        type="file"
        accept={ACCEPT}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void open(f, next.current)
        }}
      />
      <header className="qc-nav">
        <div>
          <button className="logoBtn" onClick={exit} aria-label="帧契首页">
            <Brand />
          </button>
          {home ? (
            <nav aria-label="主要功能">
              <span aria-current="page">本机快检</span>
              <button className="cp-nav" disabled={busy} onClick={() => feedbackMode(true)}>
                客户核对
              </button>
              {!portable && (
                <>
                  <a href="#demo=v1">三版样片</a>
                  <a href="#demo=v1&lab=1">选帧实验室</a>
                </>
              )}
              <a href={repo + '#quickstart'} target="_blank" rel="noreferrer">
                团队工作台
                <ArrowUpRight size={13} />
              </a>
            </nav>
          ) : (
            <div className="qc-steps">
              {['检查设置', '本机分析', '复核交付'].map((v, i) => {
                const n = mode === 'setup' ? 0 : mode === 'run' ? 1 : 2
                return (
                  <span key={i} className={n >= i ? 'active' : ''}>
                    <b>{i < n ? <Check size={12} /> : i + 1}</b>
                    {v}
                    {i < 2 && <ChevronRight size={12} />}
                  </span>
                )
              })}
            </div>
          )}
          <div className="qc-nav-right">
            <button className="quiet" onClick={privacy} aria-label="本机处理说明">
              <CircleHelp size={16} />
              <span>使用说明</span>
            </button>
            {home ? (
              <GitHub />
            ) : (
              <span className="qc-trust">
                <ShieldCheck size={15} />
                本机处理
              </span>
            )}
          </div>
        </div>
      </header>
      {home && (
        <>
          {(!ready || !!failure) && (
            <div className="qc-banner">
              <ErrorLine
                text={failure || '当前环境不支持本机识别。建议用桌面版 Chrome 或 Edge 打开，可以先查看样片。'}
              />
            </div>
          )}
          <Landing
            pick={() => pick()}
            sample={() => void open(1)}
            openPrivacy={privacy}
            feedback={() => feedbackMode(true)}
            busy={busy}
            drag={drag}
          />
        </>
      )}
      {clip && mode === 'setup' && (
        <Setup
          key={clip.url}
          clip={clip}
          brief={brief}
          change={change}
          subs={subs}
          sub={sub}
          back={() => {
            if (session) {
              change(session.spec)
              sub(session.cues.filter((c) => c.source === 'captions'))
              setMode('result')
              fail('')
              top()
            } else if (previous) show('exit')
            else reset()
          }}
          backName={session ? '返回已有结果' : previous ? '结束对比' : '重新选择'}
          pick={() => (touched ? show('exit') : pick())}
          start={() => void start()}
          busy={busy}
          revision={!!previous}
          existing={!!session}
          prior={previous}
          work={work}
          loadWork={(item) => {
            resume(item)
            if (item) change(item.ticket.spec)
            fail('')
          }}
          loadTicket={(data) => {
            if (data) {
              compare(data.prior)
              change(data.spec)
            } else {
              compare(undefined)
            }
            fail('')
          }}
          demo={demo}
          cache={cache}
          failure={failure}
        />
      )}
      {clip && mode === 'run' && <Progress phase={phase} clip={clip} stop={stop} />}
      {clip && session && mode === 'result' && (
        <Result
          clip={clip}
          session={session}
          version={version}
          checks={checks}
          marks={marks}
          update={mark}
          pins={pins}
          setPins={setPins}
          previous={previous}
          demo={demo}
          back={() => {
            setMode('setup')
            top()
          }}
          next={() => another(false)}
          nextDemo={() => another(true)}
          reset={exit}
          notify={notify}
          add={supplement}
          adding={adding}
          stop={stop}
        />
      )}
      <footer className="qc-foot">
        <div>
          <span>
            帧契 CutPact <i> / </i>
            {portable ? '离线快检' : '本机快检 · 公开试用'}
          </span>
          <div>
            {home && !portable && <a href="#demo=v1">三版样片</a>}
            <button onClick={privacy}>隐私与模型</button>
            <a href={repo + '/issues/new/choose'} target="_blank" rel="noreferrer">
              反馈问题 <ArrowUpRight size={13} />
            </a>
          </div>
        </div>
      </footer>
      {dialog === 'privacy' && (
        <Modal title="本机处理与隐私" onClose={() => show('')}>
          <div className="qc-about">
            <div>
              <LockKeyhole size={18} />
              <div>
                <h3>素材不上传</h3>
                <p>
                  {portable
                    ? '模型和示例已打包在此文件内。'
                    : '网站提供应用、虚构样片与模型文件，浏览器下载时会向站点发起普通资源请求。'}
                  页面在本机读取所选素材，不发送视频、字幕、文件名和结果。结束检查或关闭后不保留项目，请提前导出需要的内容。
                </p>
                <p>
                  本机快检面向短片初筛，支持浏览器能解码的 MP4、MOV、WebM 和静态
                  JPG、PNG。抽帧与识别都可能出错，关键事实需回看原片。
                </p>
              </div>
            </div>
            <div>
              <HardDrive size={18} />
              <div>
                <h3>识别引擎</h3>
                <p>
                  逐帧浏览基于 WebCodecs 和 Mediabunny
                  1.66.8。浏览的帧只用于挑选候选画面，不会对每一帧做文字识别。
                  <a
                    href="https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz"
                    target="_blank"
                    rel="noreferrer"
                  >
                    获取 MPL 2.0 组件源码
                  </a>
                </p>
                <p>
                  PP-OCRv4 画面识别及运行时约 30.5 MB。普通话口播使用 Zipformer CTC 量化模型，另约 26.4
                  MB。关闭口播后仍可导入 SRT / VTT 字幕。
                </p>
                {!portable && (
                  <>
                    <p>
                      浏览器可能保存公开的模型文件以便复用。清理下方缓存不会删除浏览器的普通网络缓存或已导出的文件。
                    </p>
                    <p>
                      当前模型缓存　画面{cache.vision ? '已就绪' : '未就绪'} · 口播
                      {cache.voice ? '已就绪' : '未就绪'}
                    </p>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          await clearCache()
                          refresh()
                          notify('已清理应用的模型缓存。')
                        } catch {
                          notify('当前环境不支持管理模型缓存。')
                        }
                      }}
                    >
                      <Trash2 size={15} />
                      清理模型缓存
                    </button>
                  </>
                )}
              </div>
            </div>
            <p>
              保存草稿会在本机计算原片指纹，并写入你的批注和意见。请妥善保管。需要保密的项目请使用受控设备和可信浏览器。请勿向公开反馈区附上客户素材、未发布价格或个人信息。
            </p>
            <a
              href={portable ? repo + '/tree/main/web/engine-notices' : './engine/notices/README.txt'}
              target="_blank"
              rel="noreferrer"
            >
              模型来源与许可说明 <ArrowUpRight size={14} />
            </a>
          </div>
        </Modal>
      )}
      {dialog && dialog !== 'privacy' && (
        <Modal
          title={dialog === 'exit' ? '结束本次检查？' : '切换到下一版？'}
          onClose={() => show('')}
          hint={
            dialog === 'exit'
              ? '将清除页面内的素材和检查结果。已导出的文件不受影响。'
              : '切换后只保留用于比较的上一版检查项，上一版的复核意见和画面批注将被清除。请先导出需要保留的清单。'
          }
        >
          <div className="qc-confirm">
            <button className="btn" onClick={() => show('')}>
              返回
            </button>
            <button
              className="btn primary"
              onClick={() => {
                const action = dialog
                show('')
                if (action === 'exit') reset()
                else if (action === 'demo') void open(demo + 1, true)
                else pick(true)
              }}
            >
              {dialog === 'exit' ? '结束并清除' : '继续切换'}
            </button>
          </div>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
