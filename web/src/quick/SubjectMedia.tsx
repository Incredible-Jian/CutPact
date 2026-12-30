import { useEffect, useRef, useState } from 'react'
import { CirclePlay, FileCheck2, Image as ImageIcon, Maximize2, X } from 'lucide-react'
import { ErrorLine, Modal, Spin } from '../ui'
import type { RequestSheet, Subject } from './exchange'
import { location, matchOriginal, position } from './exchange'
import { inspect, seek } from './media'
import type { Clip } from './types'

export function AttachSource({
  sheet,
  clip,
  attach,
}: {
  sheet: RequestSheet
  clip?: Clip
  attach: (file?: Clip) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => () => active.current?.abort(), [])
  async function openFile(file: File) {
    if (busy) return
    active.current?.abort()
    const job = new AbortController()
    const signal = job.signal
    active.current = job
    fail('')
    wait(true)
    let result: Clip | undefined
    try {
      await matchOriginal(sheet, file)
      signal.throwIfAborted()
      result = await inspect(file, signal)
      signal.throwIfAborted()
      if (result.poster !== sheet.poster || Math.abs(result.duration - sheet.duration) > 0.25)
        throw Error('文件时长或类型与核对单不符。')
      attach(result)
      result = undefined
    } catch (e) {
      if (!signal.aborted)
        fail(e instanceof Error && /[一-龥]/.test(e.message) ? e.message : '无法读取原件，仍可按核对单回复。')
    } finally {
      if (result) URL.revokeObjectURL(result.url)
      if (!signal.aborted) wait(false)
    }
  }
  return (
    <div className="cp-origin">
      <div className="cp-row">
        <div>
          <FileCheck2 size={18} />
          <span>{clip ? '文件内容一致，可逐项回看' : '手里有送审原件？可在本机核对版本。'}</span>
        </div>
        <input
          ref={input}
          type="file"
          hidden
          aria-label="选择送审原件"
          accept={
            sheet.poster ? 'image/jpeg,image/png' : '.mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm'
          }
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void openFile(file)
          }}
        />
        {clip ? (
          <button className="cp-text" onClick={() => attach()}>
            <X size={15} />
            移除原件
          </button>
        ) : (
          <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Spin text="正在比对文件" /> : '选择本机原件'}
          </button>
        )}
      </div>
      <ErrorLine text={error} />
    </div>
  )
}

function OriginalVideo({ clip, at }: { clip: Clip; at: number }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, fail] = useState('')
  const [ready, set] = useState(false)
  const stop = useRef<number | null>(null)
  const active = useRef<AbortController | null>(null)
  async function jump(play: boolean) {
    const v = video.current
    if (!v) return
    active.current?.abort()
    const ctrl = new AbortController()
    active.current = ctrl
    try {
      fail('')
      v.pause()
      stop.current = null
      await seek(v, play ? Math.max(0, at - 1.25) : at, ctrl.signal)
      ctrl.signal.throwIfAborted()
      set(true)
      if (play) {
        stop.current = Math.min(clip.duration, at + 1.8)
        await v.play()
      }
    } catch {
      if (!ctrl.signal.aborted) fail('浏览器没有自动播放。可以使用播放器控件回听。')
    }
  }
  useEffect(() => {
    const el = video.current
    return () => {
      active.current?.abort()
      el?.pause()
    }
  }, [])
  return (
    <>
      <video
        ref={video}
        src={clip.url}
        controls
        playsInline
        preload="auto"
        aria-label="已核对文件的本机原片"
        onLoadedMetadata={() => void jump(false)}
        onError={() => fail('当前浏览器无法播放此原件。')}
        onTimeUpdate={(e) => {
          if (stop.current !== null && e.currentTarget.currentTime >= stop.current) {
            stop.current = null
            e.currentTarget.pause()
          }
        }}
        onPause={() => {
          if (video.current?.ended) stop.current = null
        }}
      />
      <div className="cp-btns">
        <button className="btn" onClick={() => void jump(false)}>
          定位到这一帧
        </button>
        <button className="btn primary" disabled={!ready} onClick={() => void jump(true)}>
          <CirclePlay size={17} />
          回听前后片段
        </button>
      </div>
      <ErrorLine text={error} />
    </>
  )
}

export function SubjectMedia({
  clip,
  sheet,
  item,
  index,
}: {
  clip?: Clip
  sheet: RequestSheet
  item: Subject
  index: number
}) {
  const [shown, show] = useState<'photo' | 'original' | ''>('')
  if (!clip && !item.image) return null
  const title = '第 ' + (index + 1) + ' 项 · ' + location(sheet, item)
  return (
    <div className="cp-zoom">
      {item.image && (
        <button className="cp-text" onClick={() => show('photo')}>
          <Maximize2 size={14} />
          放大缩略图
        </button>
      )}
      {clip && (
        <button className="cp-text" onClick={() => show('original')}>
          {sheet.poster ? <ImageIcon size={15} /> : <CirclePlay size={16} />}
          {sheet.poster ? '查看本机封面' : '回看本机原片'}
        </button>
      )}
      {shown && (
        <Modal title={title} onClose={() => show('')} wide>
          <div className="cp-player">
            {shown === 'original' && clip && !sheet.poster ? (
              <OriginalVideo clip={clip} at={item.at} />
            ) : (
              <div className="cp-still">
                <img src={shown === 'original' ? clip?.url : item.image} alt={item.heading} />
                {item.point && (
                  <span
                    aria-hidden="true"
                    style={{ left: item.point[0] * 100 + '%', top: item.point[1] * 100 + '%' }}
                  />
                )}
              </div>
            )}
            <div>
              <h3>{item.heading}</h3>
              <p>{item.context}</p>
              {item.point && <p>{position(item)}</p>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
