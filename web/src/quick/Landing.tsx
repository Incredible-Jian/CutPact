import { useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Check,
  ChevronDown,
  CirclePlay,
  Download,
  FileVideo2,
  Frame,
  MonitorPlay,
  Pause,
  Play,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import { repo } from '../service'
import { Spin } from '../ui'
import { sampleUrl, portable } from './source'

const wave = [
  2, 2, 2, 11, 21, 18, 4, 18, 10, 14, 5, 17, 9, 3, 2, 2, 18, 19, 5, 13, 24, 14, 7, 16, 12, 4, 2, 13, 13, 5, 2,
  11, 5, 10, 15, 8, 7, 11, 7, 5, 2, 2, 2, 2, 2,
]
const story = [
  {
    label: '价格',
    time: '00:05.25',
    image: 'v1/f00126.jpg',
    v: 'v1',
    from: 4,
    to: 6.85,
    alt: '虚构青柚饮料样片中，画面标了到手价 59 元。',
  },
  {
    label: '贴片',
    time: '00:07.54',
    image: 'v1/f00181.jpg',
    v: 'v1',
    from: 6.9,
    to: 8.35,
    alt: '画面短暂出现“全网最低”的贴片。',
  },
  {
    label: '改版',
    time: '00:10.25',
    image: 'v2/f00246.jpg',
    v: 'v2',
    from: 9,
    to: 11.95,
    alt: '第二版画面写着“探索更多”，与交付要求不同。',
  },
]
function Example() {
  const [index, choose] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, fail] = useState(false)
  const [position, setPosition] = useState(0)
  const ref = useRef<HTMLVideoElement>(null)
  const item = story[index]
  function reset() {
    ref.current?.pause()
    setPlaying(false)
    setPosition(0)
  }
  async function toggle() {
    const media = ref.current
    if (!media) return
    if (playing) {
      reset()
      return
    }
    fail(false)
    try {
      if (!media.getAttribute('src')) media.src = sampleUrl(item.v + '/proxy.mp4')
      media.currentTime = item.from
      setPlaying(true)
      await media.play()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        fail(true)
        reset()
      }
    }
  }
  return (
    <section className="qc-example" aria-label="交互示例">
      <div className="qc-studio">
        <div className="qc-backgrid" />
        <div className="qc-monitor">
          <img
            key={item.image}
            src={sampleUrl(item.image)}
            alt={item.alt}
            width="270"
            height="480"
            fetchPriority="high"
          />
          <video
            ref={ref}
            key={item.v}
            playsInline
            preload="none"
            aria-label="虚构商品的示例片段"
            className={playing ? 'visible' : ''}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime
              if (!playing) return
              if (t >= item.to) reset()
              else setPosition(Math.max(0, (t - item.from) / (item.to - item.from)))
            }}
            onEnded={reset}
          />
          {!playing && (
            <span className={'qc-outline qc-zone-' + index}>
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
        <div className="qc-card" aria-live="polite">
          <div className="qc-card-top">
            <i />
            {index === 0 ? '价格不一致' : index === 1 ? '发现避用词' : '片尾有变化'}
            <time>{item.time}</time>
          </div>
          {index === 0 ? (
            <>
              <div className="qc-price">
                <span>
                  <MonitorPlay size={15} />
                  画面
                </span>
                <strong>
                  59<small> 元</small>
                </strong>
              </div>
              <div className="qc-price">
                <span>
                  <AudioLines size={15} />
                  口播
                </span>
                <strong>
                  39<small> 元</small>
                </strong>
              </div>
              <div className="qc-wave" aria-hidden>
                {wave.map((h, i) => (
                  <i key={i} className={i < wave.length * position ? 'on' : ''} style={{ height: h }} />
                ))}
              </div>
            </>
          ) : index === 1 ? (
            <div className="qc-annotation">
              <strong>“全网最低”</strong>
              <p>这条商单要求避开这个词。贴片只出现了约半秒。</p>
            </div>
          ) : (
            <div className="qc-annotation">
              <span>
                <X size={14} />
                新版写着
              </span>
              <strong>探索更多</strong>
              <span>
                <Check size={14} />
                交付要求
              </span>
              <b>立即选购</b>
            </div>
          )}
          <button type="button" onClick={toggle}>
            {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            {playing ? '停止播放' : index === 0 ? '回听原声' : '回看片段'}
          </button>
          {failed && <p role="alert">该浏览器未能播放样片。</p>}
        </div>
        <div className="qc-studio-id">
          <Frame size={13} /> 青柚 · 虚构样片
        </div>
        <div className="qc-edge-mark" aria-hidden>
          +
        </div>
      </div>
      <div className="qc-slides">
        {story.map((slide, i) => (
          <button
            key={slide.label}
            aria-pressed={i === index}
            onClick={() => {
              reset()
              fail(false)
              choose(i)
            }}
          >
            <small>0{i + 1}</small>
            {slide.label}
          </button>
        ))}
      </div>
    </section>
  )
}

export function Landing({
  pick,
  sample,
  openPrivacy,
  feedback,
  busy,
  drag,
}: {
  pick: () => void
  sample: () => void
  openPrivacy: () => void
  feedback: () => void
  busy: boolean
  drag: boolean
}) {
  return (
    <main className="qc-home">
      <div className="qc-lead">
        <section className="qc-intro">
          <div className="qc-tag">
            <span className="qc-signal" />
            短视频 · 本机快检
          </div>
          <h1>
            发片前，
            <br />把<em>关键细节</em>对一遍。
          </h1>
          <p className="qc-sub">
            核对画面和口播的价格，找出一闪而过的避用词。点开时间码，就能告诉剪辑师哪里要改。
          </p>
          <div className={'qc-drop' + (drag ? ' over' : '')}>
            <div className="qc-buttons">
              <button className="btn primary" disabled={busy} onClick={pick}>
                <Upload size={18} />
                选择视频或封面
              </button>
              <button className="btn" disabled={busy} onClick={sample}>
                {busy ? (
                  <Spin text="正在读取" />
                ) : (
                  <>
                    <CirclePlay size={18} />
                    用样片试试
                  </>
                )}
              </button>
            </div>
            <p>
              <FileVideo2 size={14} />
              <span>
                <span className="qc-motion">{drag ? '松开以读取这份素材' : '也可拖到这里'} · </span>视频 ≤ 90 秒
                / 200 MB · JPG、PNG ≤ 20 MB
              </span>
            </p>
          </div>
          <button className="cp-link" disabled={busy} onClick={feedback}>
            收到客户核对单？打开并回复 <ArrowRight size={14} />
          </button>
          <div className="qc-access">
            <button className="qc-privacy" onClick={openPrivacy}>
              <ShieldCheck size={16} />
              免登录，素材在本机处理 <ArrowUpRight size={13} />
            </button>
            {!portable && (
              <a
                className="qc-privacy"
                href={repo + '/releases/download/v0.4.1/CutPact-0.4.1-portable.zip'}
                target="_blank"
                rel="noreferrer"
              >
                <Download size={15} />
                下载离线版
              </a>
            )}
          </div>
        </section>
        <Example />
      </div>
      <div className="qc-briefline">
        <div>
          <span>01</span>
          <div>
            <h2>写下交付要求</h2>
            <p>填约定价、避用词或片尾文案，也可以直接检查。</p>
          </div>
        </div>
        <div>
          <span>02</span>
          <div>
            <h2>对着原片复核</h2>
            <p>跳到对应时刻，回听原声，随时补查指定画面。</p>
          </div>
        </div>
        <div>
          <span>03</span>
          <div>
            <h2>把修改点交给剪辑</h2>
            <p>导出图文清单和时间轴字幕。保存复查单，改完再对一次。</p>
          </div>
        </div>
      </div>
      <section className="qc-faq">
        <div>
          <h2>使用前，你可能想知道</h2>
          <a href={repo + '/blob/main/docs/BROWSER.md'} target="_blank" rel="noreferrer">
            使用指南与示例商单 <ArrowUpRight size={15} />
          </a>
          {!portable && (
            <a href="https://incredible-jian.github.io/CutPact/webflash/#027" target="_blank" rel="noreferrer">
              一帧的字能找到吗？
              <ArrowRight size={15} />
            </a>
          )}
          {!portable && (
            <a href="#demo=v1">
              看团队版的三轮改稿 <ArrowRight size={15} />
            </a>
          )}
        </div>
        <div>
          <details>
            <summary>
              文件会传到哪里？
              <ChevronDown size={17} />
            </summary>
            <p>
              {portable ? '离线包内含模型，处理不需要联网。' : '浏览器只需下载网页、示例和模型文件。'}
              所选视频、图片、字幕和复核意见留在这个页面里。刷新或关闭后，页面不会替你保留项目。导出的文件需自行保管。
            </p>
          </details>
          <details>
            <summary>
              什么格式更容易识别？
              <ChevronDown size={17} />
            </summary>
            <p>
              建议使用桌面版 Chrome 或 Edge，选用 H.264 视频和 AAC 音轨的 MP4。MOV 和 WebM
              取决于浏览器解码支持。横排、清晰、对比明显的文字效果较好。普通话识别可关闭，也可导入 UTF-8 的 SRT
              或 VTT 字幕。
            </p>
          </details>
          <details>
            <summary>
              能保证检查出所有问题吗？
              <ChevronDown size={17} />
            </summary>
            <p>
              不能。快检通过抽帧寻找线索，细字、花字、极短贴片和变形文字可能漏掉。背景音乐、口音和品牌谐音可能导致转写错误。对金额、否定词和优惠条件，请始终看原片、听原声。工具不提供合规认证。
            </p>
          </details>
          <details>
            <summary>
              同一版还没审完，明天能接着看吗？
              <ChevronDown size={17} />
            </summary>
            <p>
              在「导出清单」里保存本版草稿。下次选回原文件，点「打开本版草稿」，核对后重新识别。给剪辑师看修改意见请用报告。收到新版本时，请导入上版复查单。
            </p>
          </details>
          <details>
            <summary>
              团队如何保留项目并安排复核？
              <ChevronDown size={17} />
            </summary>
            <p>
              可以在受控环境部署
              <a href={repo + '#quickstart'} target="_blank" rel="noreferrer">
                团队工作台
              </a>
              ，保存多版素材，分配编辑、审核等角色，按需启用双人复核。两个版本使用不同的识别引擎，结论需独立确认。
            </p>
          </details>
        </div>
      </section>
    </main>
  )
}
