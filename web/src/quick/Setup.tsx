import { useRef, useState } from 'react'
import {
  ArrowLeft,
  AudioLines,
  Check,
  CircleAlert,
  Clapperboard,
  FileText,
  Film,
  HardDrive,
  LockKeyhole,
  RefreshCw,
  ScanLine,
  Subtitles,
  X,
} from 'lucide-react'
import { ErrorLine } from '../ui'
import { captions, mb, timeOf } from './media'
import { explain } from './analyze'
import { portable } from './source'
import { validate } from './verdict'
import type { Brief, Clip, Cue, Phase } from './types'

export function MediaSummary({ clip }: { clip: Clip }) {
  return (
    <div className="qc-meta">
      <Film size={15} />
      <div>
        <strong>{clip.file.name}</strong>
        <p>
          {clip.width} × {clip.height} · {mb(clip.file.size)}
          {!clip.poster && ' · ' + timeOf(clip.duration)}
        </p>
      </div>
    </div>
  )
}
export function BriefFields({
  value,
  change,
  poster,
  locked = false,
}: {
  value: Brief
  change: (v: Brief) => void
  poster: boolean
  locked?: boolean
}) {
  const field = (id: 'forbidden' | 'required' | 'intro' | 'outro', label: string, placeholder: string) => (
    <label className="qc-field">
      {label}
      <input
        type="text"
        placeholder={placeholder}
        value={value[id]}
        maxLength={248}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => change({ ...value, [id]: e.target.value })}
      />
    </label>
  )
  return (
    <fieldset className="qc-fields" disabled={locked}>
      <legend>
        {locked ? '沿用上一版的要求' : '交付要求'}
        <span>{locked ? '同一组规则对比' : '选填 · 多个词用逗号隔开'}</span>
      </legend>
      <div className="qc-grid">
        <label className="qc-field">
          约定到手价
          <span className="qc-amount">
            <input
              type="text"
              inputMode="decimal"
              value={value.price}
              maxLength={14}
              placeholder="如 39.90"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => change({ ...value, price: e.target.value })}
            />
            <i>元</i>
          </span>
        </label>
        {field('required', '画面里必须出现', '如 品牌名、产品名')}
      </div>
      {field('forbidden', poster ? '画面避用词' : '画面、口播和字幕避用词', '如 绝对有效，全网最低')}
      {!poster && (
        <div className="qc-grid">
          {field('intro', '片头 3 秒须出现', '如 青柚')}
          {field('outro', '片尾 3 秒须出现', '如 立即选购')}
        </div>
      )}
    </fieldset>
  )
}

type Inputs = {
  clip: Clip
  brief: Brief
  change: (v: Brief) => void
  subs: Cue[]
  sub: (d: Cue[]) => void
  back: () => void
  pick: () => void
  start: () => void
  busy: boolean
  revision: boolean
  demo: number
  cache: { vision: boolean; voice: boolean }
  failure: string
  backName: string
}
export function Setup({
  clip,
  brief,
  change,
  subs,
  sub,
  back,
  pick,
  start,
  busy,
  revision,
  demo,
  cache,
  failure,
  backName,
}: Inputs) {
  const file = useRef<HTMLInputElement>(null)
  const [error, showError] = useState('')
  const [reading, setReading] = useState(false)
  const invalid = validate(brief, clip.poster)
  async function load(f?: File) {
    if (!f) return
    setReading(true)
    try {
      if (f.size > 512 * 1024) throw Error('字幕不能超过 512 KB。')
      const parsed = captions(await f.text(), clip.duration)
      showError('')
      sub(parsed)
    } catch (e) {
      sub([])
      showError(explain(e, '无法读取该字幕。'))
    } finally {
      setReading(false)
    }
  }
  const voice = !clip.poster && brief.voice
  const size = (cache.vision ? 0 : 30.5) + (cache.voice || !voice ? 0 : 26.4)
  return (
    <main className="qc-task">
      <button className="qc-back" onClick={back} disabled={busy}>
        <ArrowLeft size={15} />
        {backName}
      </button>
      <div className="qc-heading">
        <div>
          <h1>{revision ? '复查新版' : clip.poster ? '检查这张封面' : '检查这条视频'}</h1>
          <p>
            {demo
              ? '这是虚构商单。可以直接按预填要求，在当前设备上运行识别。'
              : '只填写关心的项目。避用词是可删改的示例，不是平台规则。'}
          </p>
        </div>
        <span className="qc-label">
          <LockKeyhole size={14} />
          仅在本机处理
        </span>
      </div>
      <div className="qc-setup">
        <section className="qc-file-panel">
          <div className="qc-media">
            {clip.poster ? (
              <img src={clip.url} alt="待检查的封面" />
            ) : (
              <video aria-label="待检查的视频" src={clip.url} controls playsInline preload="auto" />
            )}
          </div>
          <div className="qc-info">
            <MediaSummary clip={clip} />
            <button className="btn" onClick={pick} disabled={busy}>
              <RefreshCw size={14} />
              更换
            </button>
          </div>
        </section>
        <section className="qc-setting">
          <BriefFields value={brief} change={change} poster={clip.poster} locked={revision} />
          {!clip.poster && (
            <div className="qc-optional">
              <label className="qc-switch">
                <AudioLines size={18} />
                <span>
                  <strong>识别普通话口播</strong>
                  <small>生成可回听的片段，数字和谐音仍需复核</small>
                </span>
                <input
                  type="checkbox"
                  checked={brief.voice}
                  onChange={(e) => change({ ...brief, voice: e.target.checked })}
                  disabled={revision}
                />
              </label>
              <label className="qc-switch">
                <ScanLine size={18} />
                <span>
                  <strong>提高抽帧密度</strong>
                  <small>适合切换快、贴片多的短片，耗时会增加</small>
                </span>
                <input
                  type="checkbox"
                  checked={brief.thorough}
                  onChange={(e) => change({ ...brief, thorough: e.target.checked })}
                  disabled={revision}
                />
              </label>
              <div className="qc-subtitle">
                <input
                  hidden
                  type="file"
                  ref={file}
                  accept=".srt,.vtt"
                  aria-label="导入字幕文件"
                  onChange={(e) => {
                    void load(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                <button onClick={() => file.current?.click()} disabled={reading} className="quiet">
                  <Subtitles size={17} />
                  {reading ? '正在解析' : subs.length ? '已读入 ' + subs.length + ' 条字幕 · 更换' : '导入字幕'}
                </button>
                {subs.length || error ? (
                  <button
                    className="icon"
                    aria-label="移除字幕"
                    onClick={() => {
                      sub([])
                      showError('')
                    }}
                  >
                    <X size={15} />
                  </button>
                ) : (
                  <small>SRT / VTT · 可选</small>
                )}
              </div>
              <ErrorLine text={error} />
            </div>
          )}
          {clip.poster && (
            <div className="qc-cover-note">
              <FileText size={17} />
              封面只核对画面文字。建议使用对比清晰的横排文字。
            </div>
          )}
          <div className="qc-start">
            <ErrorLine text={invalid || failure} />
            {failure && !invalid && <span className="qc-muted">可以调整选项后重试，或更换素材。</span>}
            <button className="btn primary" disabled={busy || reading || !!error || !!invalid} onClick={start}>
              <Clapperboard size={18} />
              {failure ? '重试本机检查' : revision ? '对比检查' : '开始本机检查'}
            </button>
            <p>
              <HardDrive size={14} />
              {portable
                ? '模型已内置 · 无需联网'
                : size === 0
                  ? '发现本机模型缓存，启动前会再次校验'
                  : '本次需加载约 ' + size.toFixed(1) + ' MB 模型与引擎 · 可缓存复用'}
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}

export function Progress({ phase, clip, stop }: { phase: Phase; clip: Clip; stop: () => void }) {
  const percent = Math.min(100, Math.round(phase.value * 100))
  return (
    <main className="qc-task qc-busy">
      <section>
        <span className="qc-label">
          <LockKeyhole size={15} />
          本机处理中
        </span>
        <div className="qc-motion-demo">
          <span />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="qc-progress-title">
          <h1 aria-live="polite">{phase.label}</h1>
          <span>{percent}%</span>
        </div>
        <progress max="100" value={percent} aria-label="本机检查进度" />
        <p className="qc-progress-note">{phase.detail}</p>
        <div className="qc-phase-labels">
          {(clip.poster
            ? [
                ['准备引擎', 0.16],
                ['图文识别', 0.94],
                ['核对要求', 1],
              ]
            : [
                ['准备引擎', 0.16],
                ['读取素材', 0.52],
                ['识别与补查', 0.99],
                ['核对要求', 1],
              ]
          ).map(([text, v]) => (
            <span key={text} className={phase.value >= Number(v) ? 'done' : ''}>
              {phase.value >= Number(v) && <Check size={12} />}
              {text}
            </span>
          ))}
        </div>
        <div className="qc-info">
          <MediaSummary clip={clip} />
          <button onClick={stop} className="btn">
            <X size={15} />
            取消检查
          </button>
        </div>
      </section>
      <p>
        <CircleAlert size={15} />
        请保持此标签页开启。切到后台可能使本机解码暂停。
      </p>
    </main>
  )
}
