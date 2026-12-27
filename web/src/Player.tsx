import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BoxSelect,
  ChevronsLeft,
  ChevronsRight,
  Crosshair,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  ScanSearch,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { clsx } from 'clsx'
import { Spin } from './ui'
import type { Jump, Reviewed } from './types'
import { fileUrl, minutes, risk, titleOf, lastProxyFrame } from './service'

type Props = {
  cut: Reviewed
  jump: Jump
  onPick: (key: string) => void
  onFocus: (time: number) => void
  onInspect?: (n: number) => void
}
export function Player({ cut, jump, onPick, onFocus, onInspect }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const shell = useRef<HTMLElement>(null)
  const clipEnd = useRef<number | undefined>(undefined)
  const [time, setTime] = useState(jump.time)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [overlay, setOverlay] = useState(true)
  const [full, setFull] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [broken, setBroken] = useState(false)
  const [stillReady, setStillReady] = useState('')
  const [stillError, setStillError] = useState('')
  const [waiting, setWaiting] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [pulse, setPulse] = useState(false)
  const r = cut.report
  const duration = r.meta.duration
  const ev = jump.eid ? r.evidence[jump.eid] : null
  const box = ev?.box
  const locked = !!ev && ev.source === 'screen' && !playing && Math.abs(ev.start - time) < 0.028
  const seek = useCallback(
    (t: number, playTo?: number) => {
      const v = video.current
      if (!v) return
      v.pause()
      clipEnd.current = playTo
      const next = Math.max(0, Math.min(t, duration))
      setTime(next)
      if (v.readyState >= 1) v.currentTime = next
      if (playTo) {
        v.muted = false
        setMuted(false)
        void v.play().catch(() => setPulse(true))
      }
    },
    [duration],
  )
  const play = useCallback(() => {
    const v = video.current
    if (!v) return
    if (!v.paused) {
      v.pause()
      return
    }
    clipEnd.current = undefined
    setPulse(false)
    if (v.ended || v.currentTime >= duration - 0.02) v.currentTime = 0
    void v.play().catch(() => setPulse(true))
  }, [duration])
  const step = useCallback(
    (by: number) => {
      seek((video.current?.currentTime || 0) + by)
    },
    [seek],
  )
  useEffect(() => {
    seek(jump.time, jump.playTo)
  }, [jump, seek])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        document.querySelector('dialog[open]') ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target as HTMLElement)?.closest('input,button,textarea,select,a,[contenteditable]')
      )
        return
      if (e.code === 'Space') {
        play()
        e.preventDefault()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        step((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 1 / 24))
        e.preventDefault()
      }
      if (e.key === 'Escape' && full && !document.fullscreenElement) setFull(false)
    }
    function fs() {
      setFull(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', fs)
    window.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('fullscreenchange', fs)
      window.removeEventListener('keydown', keys)
    }
  }, [play, step, full])
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const refresh = () => {
      const v = video.current
      if (!v) return
      setTime(v.currentTime)
      if (clipEnd.current !== undefined && v.currentTime >= clipEnd.current) {
        v.pause()
        clipEnd.current = undefined
        return
      }
      raf = requestAnimationFrame(refresh)
    }
    refresh()
    return () => cancelAnimationFrame(raf)
  }, [playing])
  const focusFrame = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else if (full) setFull(false)
    else if (shell.current?.requestFullscreen) void shell.current.requestFullscreen().catch(() => setFull(true))
    else setFull(true)
  }
  const pct = Math.min(100, Math.max(0, (time / duration) * 100))
  const frameAt = (t: number) => Math.max(0, Math.min(lastProxyFrame(r.meta), Math.floor(t * 24 + 0.013)))
  const markers = r.findings
    .filter((f) => risk(f) && f.evidence.length)
    .map((f, i) => ({
      id: f.rule_id,
      time: r.evidence[f.evidence[0]].start,
      label: titleOf(f, r.rules[f.rule_id]),
      i,
    }))
  const caption = Object.values(r.evidence).find(
    (e) => e.source === 'speech' && time >= e.start && time < e.end,
  )
  const [showCaption, setCaption] = useState(false)
  const source = fileUrl(cut, 'proxy.mp4')
  const poster = ev?.frame ? fileUrl(cut, ev.frame) : undefined
  const hasStill = Boolean(locked && poster && poster === stillReady)
  const needsStill = Boolean(locked && poster && poster !== stillError && !hasStill)
  const ticks = Array.from({ length: 7 }, (_, i) => (duration * i) / 6)
  const wave = r.wave.length ? r.wave : Array.from({ length: 90 }, () => 0.03)
  return (
    <section ref={shell} className={clsx('player', { full })} aria-label="原片复核">
      <div className="viewer">
        <div className="frameMeta">
          <span>
            <ScanLine size={15} />
            {r.meta.width} × {r.meta.height}
          </span>
        </div>
        <div className="viewToggles">
          <button
            title="识别框"
            aria-label="显示识别框"
            aria-pressed={overlay}
            onClick={() => setOverlay(!overlay)}
          >
            <BoxSelect size={16} />
            <span>识别框</span>
          </button>
          {r.coverage.speech && (
            <button
              title="自动转写字幕"
              aria-label="CC 自动转写字幕"
              aria-pressed={showCaption}
              onClick={() => setCaption(!showCaption)}
            >
              CC
            </button>
          )}
        </div>
        <div
          className="screen"
          style={{
            aspectRatio: r.meta.width + '/' + r.meta.height,
            height: 'min(100cqh, ' + (100 * r.meta.height) / r.meta.width + 'cqw)',
          }}
        >
          <video
            ref={video}
            preload="auto"
            src={source}
            playsInline
            muted={muted}
            poster={poster}
            onClick={play}
            onLoadedMetadata={() => {
              setLoaded(true)
              seek(jump.time, jump.playTo)
            }}
            onError={() => setBroken(true)}
            onWaiting={() => setWaiting(true)}
            onLoadedData={() => setWaiting(false)}
            onCanPlay={() => setWaiting(false)}
            onPlaying={() => setWaiting(false)}
            onPlay={() => {
              setPlaying(true)
              setPulse(false)
            }}
            onPause={() => setPlaying(false)}
            onSeeked={(e) => setTime(e.currentTarget.currentTime)}
            aria-label={cut.filename}
          />
          {locked && poster && poster !== stillError && (
            <img
              key={poster}
              className="still"
              src={poster}
              fetchPriority="high"
              onLoad={() => setStillReady(poster)}
              onError={() => {
                setStillError(poster)
                setStillReady('')
              }}
              alt={'识别证据 ' + ev.text}
            />
          )}
          {!broken && !pulse && !hasStill && (waiting || needsStill) && (
            <span role="status" className="loadingFrame">
              <Spin text={needsStill ? '正在载入证据帧' : '正在载入视频'} />
            </span>
          )}
          {overlay && hasStill && box && (
            <div
              className="ocrBox"
              style={{
                top: box[1] * 100 - 0.45 + '%',
                left: box[0] * 100 - 1 + '%',
                width: (box[2] - box[0]) * 100 + 2 + '%',
                height: (box[3] - box[1]) * 100 + 0.9 + '%',
              }}
            >
              <i />
              <i />
              <i />
              <i />
            </div>
          )}
        </div>
        {showCaption && caption && <div className="caption">{caption.text}</div>}
        {broken ? (
          <div className="playError">代理视频暂时不可用，请刷新重试。</div>
        ) : (
          pulse && (
            <button className="playError" onClick={play}>
              点击继续播放
            </button>
          )
        )}
        <button
          className="focusTime"
          title="查看附近识别内容"
          onClick={() => {
            video.current?.pause()
            onFocus(time)
          }}
        >
          <Crosshair size={14} />
          查看此处证据
        </button>
        {onInspect && (
          <button
            className="focusTime inspectFrame"
            aria-label="补查这一帧"
            title="暂停并对该画面补查一次文字"
            onClick={() => {
              const v = video.current
              v?.pause()
              onInspect(frameAt(locked ? time : (v?.currentTime ?? time)))
            }}
          >
            <ScanSearch size={14} /> 补查这一帧
          </button>
        )}
        <span className="frameCount">F{String(frameAt(time)).padStart(4, '0')}</span>
      </div>
      <div className="playerFoot">
        <div className="transport">
          <div className="leftPlay">
            <button
              className="playButton"
              onClick={play}
              title="空格键"
              aria-label={playing ? '暂停' : '播放'}
              disabled={!loaded}
            >
              {playing ? (
                <Pause size={15} fill="currentColor" />
              ) : time >= duration ? (
                <RotateCcw size={16} />
              ) : (
                <Play size={15} fill="currentColor" />
              )}
            </button>
            <button onClick={() => step(-1 / 24)} className="step" aria-label="上一帧" title="上一帧 ←">
              <ChevronsLeft size={17} />
            </button>
            <button onClick={() => step(1 / 24)} className="step" aria-label="下一帧" title="下一帧 →">
              <ChevronsRight size={17} />
            </button>
            <span className="timer">
              <b>{minutes(time)}</b>
              <em>/</em>
              {minutes(duration)}
            </span>
          </div>
          <div className="rightPlay">
            <button
              onClick={() => {
                const s = speed === 1 ? 1.5 : speed === 1.5 ? 2 : speed === 2 ? 0.5 : 1
                video.current!.playbackRate = s
                setSpeed(s)
              }}
              aria-label={speed + '× 切换播放速度'}
            >
              {speed}×
            </button>
            <button
              disabled={!r.meta.audio}
              onClick={() => setMuted(!muted)}
              aria-label={muted ? '开声音' : '静音'}
            >
              {muted || !r.meta.audio ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <button aria-label={full ? '退出全屏' : '全屏'} onClick={focusFrame}>
              {full ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
          </div>
        </div>
        <div className="timeline">
          <div className="wave">
            {wave.map((h, i) => (
              <i
                key={i}
                className={(i / wave.length) * 100 < pct ? 'played' : ''}
                style={{ height: Math.max(8, h * 100) + '%' }}
              />
            ))}
          </div>
          <input
            type="range"
            aria-label="视频时间轴"
            min={0}
            max={duration}
            step={0.001}
            value={time}
            onChange={(e) => seek(Number(e.target.value))}
          />
          {markers.map((m) => (
            <button
              key={m.id}
              className="marker"
              aria-label={m.i + 1 + ' 定位' + m.label}
              title={m.label + ' · ' + minutes(m.time)}
              style={{
                left: (m.time / duration) * 100 + '%',
                top:
                  -3 -
                  (m.i % 2 === 1 &&
                  markers.slice(0, m.i).some((x) => Math.abs(m.time - x.time) < duration * 0.035)
                    ? 12
                    : 0),
              }}
              onClick={() => onPick(m.id)}
            >
              {m.i + 1}
            </button>
          ))}
          <div className="cursor" style={{ left: pct + '%' }} />
        </div>
        <div className="ruler">
          {ticks.map((t, i) => (
            <span key={i}>{duration < 6 ? t.toFixed(1) + 's' : minutes(t, false)}</span>
          ))}
        </div>
      </div>
    </section>
  )
}
