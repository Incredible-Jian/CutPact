import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Crosshair, Play, RotateCcw } from 'lucide-react'
import { clsx } from 'clsx'
import { Modal, Spin } from './ui'
import { minutes, repo } from './service'
import { demoAsset } from './assets'
import { LabReading } from './Reinspect'
import './lab.css'

const methods = { uniform: '均匀抽帧', adaptive: '变化与覆盖', dense: '提高扫描频率', precise: '笔画变化引导' }
type Method = keyof typeof methods
const keys = Object.keys(methods) as Method[]
type Arm = { frames: number[]; located: boolean; saw: boolean; status: string; evidence_frames: number[] }
type Item = Record<Method, Arm> & {
  case: { id: number; start: number; end: number; text: string; positive: boolean; style: string }
}
type Data = {
  summary: {
    positive: number
    negative: number
    methods: Record<Method, { hit: number; median_ms: number; recall: number; false_alarms: number }>
  }
  examples: Item[]
}
const titles = ['捕捉到一帧', '旧方法胜出', '四组都漏检', '原价干扰']
const lessons = [
  '只闪过一帧的禁词落在两个常规采样点之间。观察下方绿色命中点。',
  '字号小、对比度低，笔画变化引导错过目标。两种原有方法反而找到了它。',
  '单帧小字没有被四种方法选中。未检出不能排除短暂出现的词。',
  '原价不是到手价。这里没有明确的成交价证据，四组都保留为证据不足。',
]

export function Lab({ close }: { close: () => void }) {
  const [data, load] = useState<Data>()
  const [error, setError] = useState(false)
  const [idx, select] = useState(0)
  useEffect(() => {
    const c = new AbortController()
    void fetch(demoAsset('./lab/results.json'), { signal: c.signal })
      .then((res) => res.json())
      .then(load)
      .catch(() => {
        if (!c.signal.aborted) setError(true)
      })
    return () => c.abort()
  }, [])
  return (
    <Modal wide title="选帧实验室" onClose={close}>
      {!data ? (
        error ? (
          <p className="error">暂时无法读取实验记录，请刷新重试。</p>
        ) : (
          <Spin text="载入实测记录" />
        )
      ) : (
        <div className="lab">
          <div className="labIntro">
            <h3>每条视频只看 8 帧，能抓住多少次闪现？</h3>
            <p>
              108 支独立合成短片 · 72 个目标事件 · 每组每支 8 次 OCR。只有报警且引用帧落在真实区间才算命中。
            </p>
          </div>
          <div className="labBars">
            {keys.map((key) => {
              const stats = data.summary.methods[key]
              return (
                <div className={clsx('labBar', { winner: key === 'precise' })} key={key}>
                  <span>{methods[key]}</span>
                  <div>
                    <i style={{ width: stats.recall * 100 + '%' }} />
                  </div>
                  <b>
                    {stats.hit} / {data.summary.positive}
                  </b>
                  <time>{(stats.median_ms / 1000).toFixed(2)}s</time>
                </div>
              )
            })}
          </div>
          <p className="labSmall">
            右侧为本机分析耗时中位数。四组在 {data.summary.negative}{' '}
            个阴性对照中均未误报。合成实验不能代表客户视频表现。
          </p>
          <div className="labCases">
            {data.examples.map((item, i) => (
              <button key={item.case.id} aria-pressed={idx === i} onClick={() => select(i)}>
                {titles[i]}
              </button>
            ))}
          </div>
          <Replay key={idx} item={data.examples[idx]} lesson={lessons[idx]} />
          <div className="spread labEnd">
            <span>FlashCheck-H · 24 fps · 每支 8 秒</span>
            <a className="quiet" href={repo + '/tree/main/research'} target="_blank" rel="noreferrer">
              复现协议与原始记录 <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      )}
    </Modal>
  )
}
function Replay({ item, lesson }: { item: Item; lesson: string }) {
  const c = item.case
  const video = useRef<HTMLVideoElement>(null)
  const [frame, setFrame] = useState(c.start)
  const [running, play] = useState(false)
  const [ready, ok] = useState(false)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    const v = video.current
    if (!running || !v) return
    const paint = (t: number) => setFrame(Math.min(191, Math.max(0, Math.floor(t * 24 + 0.001))))
    if (typeof v.requestVideoFrameCallback === 'function') {
      let id = 0
      const draw = (_: number, metadata: VideoFrameCallbackMetadata) => {
        paint(metadata.mediaTime)
        id = v.requestVideoFrameCallback(draw)
      }
      id = v.requestVideoFrameCallback(draw)
      return () => v.cancelVideoFrameCallback(id)
    }
    let id = 0
    const draw = () => {
      paint(v.currentTime)
      id = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(id)
  }, [running])
  const go = (n: number) => {
    const v = video.current
    const f = Math.min(191, Math.max(0, n))
    if (v) {
      v.pause()
      v.currentTime = (f + 0.18) / 24
    }
    setFrame(f)
  }
  const contains = (n: number) => n >= c.start && n < c.end
  const toggle = () => {
    const v = video.current
    if (!v) return
    if (!v.paused) {
      v.pause()
      return
    }
    v.currentTime = Math.max(0, (c.start - 22) / 24)
    v.playbackRate = 0.5
    void v.play().catch(() => play(false))
  }
  return (
    <div className="replay">
      <div className="labMovie">
        <video
          preload="auto"
          playsInline
          muted
          ref={video}
          src={demoAsset('./lab/' + c.id + '.mp4')}
          onLoadedMetadata={() => {
            ok(true)
            go(frame)
          }}
          onError={() => setBroken(true)}
          onPlay={() => play(true)}
          onPause={() => play(false)}
          onEnded={() => setFrame(191)}
        />
        {broken && <p role="alert">实验短片加载失败，请刷新重试。</p>}
        <div>
          <button aria-label="实验上一帧" onClick={() => go(frame - 1)}>
            <ChevronLeft size={17} />
          </button>
          <button onClick={toggle} disabled={!ready} aria-label="慢放实验片段">
            {running ? <RotateCcw size={15} /> : <Play size={15} />}
          </button>
          <button aria-label="实验下一帧" onClick={() => go(frame + 1)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="labTrack">
        <div className="spread">
          <b>
            #{String(c.id).padStart(3, '0')} · {c.end - c.start} 帧
          </b>
          <button className="quiet" onClick={() => go(c.start)}>
            <Crosshair size={13} />
            定位真值
          </button>
        </div>
        <p>{lesson}</p>
        <div className="actual">
          <span>真值「{c.text}」</span>
          <time className={contains(frame) ? 'found' : ''}>
            F{frame} · {minutes(frame / 24)}
          </time>
        </div>
        {keys.map((k) => (
          <div className="trackRow" key={k}>
            <span>{methods[k]}</span>
            <div className="dots">
              <i
                className="truth"
                style={{ left: (c.start / 192) * 100 + '%', width: ((c.end - c.start) / 192) * 100 + '%' }}
              />
              {item[k].frames.map((f) => (
                <button
                  key={f}
                  title={methods[k] + ' · 第 ' + f + ' 帧'}
                  aria-label={methods[k] + ' 第 ' + f + ' 帧'}
                  className={clsx({ hit: contains(f), now: f === frame })}
                  style={{ left: ((f + 0.5) / 192) * 100 + '%' }}
                  onClick={() => go(f)}
                />
              ))}
            </div>
            <small className={item[k].located ? 'good' : ''}>
              {c.positive ? (item[k].located ? '命中' : '漏检') : '未决'}
            </small>
          </div>
        ))}
        <p className="labSmall">橙色竖带为贴片实际区间，圆点为选中的帧。点击任意圆点回看。</p>
        <LabReading sample={String(c.id)} frame={frame} stop={() => video.current?.pause()} />
      </div>
    </div>
  )
}
