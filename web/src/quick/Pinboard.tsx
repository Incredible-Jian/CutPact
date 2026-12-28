import { useState } from 'react'
import { Crosshair, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { Modal } from '../ui'
import { pixels, timeOf } from './media'
import type { Clip, Pin } from './types'

type Props = {
  pins: Pin[]
  setPins: (list: Pin[]) => void
  clip: Clip
  pause: () => void
  seek: (time: number) => void
  getMedia: () => HTMLVideoElement | HTMLImageElement | null
  notify: (message: string) => void
  disabled: boolean
}
const maxPins = 24
const coord = (n: number) => Math.min(1, Math.max(0, Math.round(n * 1000) / 1000))
const directions: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
}

export function Pinboard({ pins, setPins, clip, pause, seek, getMedia, notify, disabled }: Props) {
  const [draft, edit] = useState<Pin>()
  const [confirm, ask] = useState<'remove' | 'discard' | ''>('')
  const original = pins.find((n) => n.id === draft?.id)
  const label = (time: number) => (clip.poster ? '封面' : timeOf(time))
  function begin(pin?: Pin) {
    pause()
    ask('')
    if (pin) {
      seek(pin.at)
      edit(pin)
      return
    }
    const media = getMedia()
    if (
      !media ||
      (media instanceof HTMLVideoElement ? media.readyState < 2 || media.seeking : !media.naturalWidth)
    ) {
      notify('当前画面还在加载，请等画面稳定后再加批注。')
      return
    }
    try {
      const at = media instanceof HTMLVideoElement ? media.currentTime : 0
      const image = pixels(clip, 620)
      image.draw(media)
      edit({ id: Math.max(0, ...pins.map((n) => n.id)) + 1, at, text: '', thumb: image.thumb() })
    } catch {
      notify('暂时无法读取当前画面，请暂停原片后再试。')
    }
  }
  function cancel() {
    if (confirm) {
      ask('')
      return
    }
    if (draft && (draft.text !== (original?.text ?? '') || draft.point !== original?.point)) {
      ask('discard')
      return
    }
    edit(undefined)
  }
  function save() {
    if (!draft?.text.trim()) return
    setPins(
      [...pins.filter((n) => n.id !== draft.id), { ...draft, text: draft.text.trim() }].sort(
        (a, b) => a.at - b.at || a.id - b.id,
      ),
    )
    edit(undefined)
    notify('已记录画面批注。导出清单后可交给剪辑师。')
  }
  function point(x: number, y: number) {
    if (draft) edit({ ...draft, point: [coord(x), coord(y)] })
  }
  return (
    <div className="qc-pins">
      <div className="qc-pin-bar">
        <button className="quiet" onClick={() => begin()} disabled={disabled || pins.length >= maxPins}>
          <Plus size={15} />
          给画面加批注
        </button>
        <small>{pins.length ? '本版 ' + pins.length + ' / ' + maxPins + ' 条' : '可点选具体位置'}</small>
      </div>
      {pins.length > 0 && (
        <ol aria-label="本版画面批注">
          {pins.map((pin) => (
            <li key={pin.id}>
              <button
                className="qc-pin-jump"
                disabled={disabled}
                onClick={() => begin(pin)}
                title="回到这一帧并查看位置"
              >
                <time>{label(pin.at)}</time>
                {pin.point && <MapPin size={14} aria-label="已标位置" />}
                <span>{pin.text}</span>
                <Pencil size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ol>
      )}
      {draft && (
        <Modal title={(original ? '编辑' : '新增') + '画面批注 · ' + label(draft.at)} onClose={cancel}>
          {confirm ? (
            <div className="qc-pin-confirm">
              <h3>{confirm === 'remove' ? '删除这条画面批注？' : '放弃还没保存的修改？'}</h3>
              <p>
                {confirm === 'remove'
                  ? '原片与自动识别结果不会改变。已下载的文件仍保留这条批注。'
                  : '已保存的内容不会受影响。'}
              </p>
              <div className="qc-confirm">
                <button className="btn" onClick={() => ask('')}>
                  继续编辑
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    if (confirm === 'remove') setPins(pins.filter((n) => n.id !== draft.id))
                    ask('')
                    edit(undefined)
                  }}
                >
                  {confirm === 'remove' ? '确认删除' : '放弃修改'}
                </button>
              </div>
            </div>
          ) : (
            <div className="qc-pin-edit">
              <div className="qc-pin-stage">
                <button
                  className="qc-pin-target"
                  aria-label="点选画面位置，方向键可微调"
                  style={{ width: 'min(100%, ' + (39 * clip.width) / clip.height + 'vh)' }}
                  onClick={(e) => {
                    if (e.detail === 0) {
                      if (!draft.point) point(0.5, 0.5)
                      return
                    }
                    const b = e.currentTarget.getBoundingClientRect()
                    point((e.clientX - b.x) / b.width, (e.clientY - b.y) / b.height)
                  }}
                  onKeyDown={(e) => {
                    const delta = directions[e.key]
                    if (delta) {
                      e.preventDefault()
                      const [x, y] = draft.point ?? [0.5, 0.5]
                      point(x + delta[0] * 0.01, y + delta[1] * 0.01)
                    }
                  }}
                >
                  <img src={draft.thumb} alt="" draggable={false} />
                  {draft.point && (
                    <i style={{ left: draft.point[0] * 100 + '%', top: draft.point[1] * 100 + '%' }} />
                  )}
                </button>
              </div>
              <div className="qc-pin-help">
                <Crosshair size={15} />
                <span aria-live="polite">
                  {draft.point
                    ? '横向 ' +
                      Math.round(100 * draft.point[0]) +
                      '% · 纵向 ' +
                      Math.round(100 * draft.point[1]) +
                      '%'
                    : '点画面标位置，也可只写意见'}
                </span>
                {draft.point && (
                  <button className="quiet" onClick={() => edit({ ...draft, point: undefined })}>
                    清除位置
                  </button>
                )}
              </div>
              <label>
                给剪辑师的批注
                <textarea
                  maxLength={240}
                  placeholder="例如，瓶身右侧的字幕挡住了商品标志，请往下移。"
                  rows={3}
                  value={draft.text}
                  onChange={(e) => edit({ ...draft, text: e.target.value })}
                />
              </label>
              <p>只关联这版素材。用报告交接，用本版草稿续审。新版复查单不带批注。</p>
              <div className="qc-confirm">
                {original && (
                  <button className="quiet qc-pin-remove" onClick={() => ask('remove')}>
                    <Trash2 size={15} />
                    删除
                  </button>
                )}
                <button className="btn" onClick={cancel}>
                  取消
                </button>
                <button className="btn primary" disabled={!draft.text.trim()} onClick={save}>
                  保存批注
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
