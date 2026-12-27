import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ScanSearch, ExternalLink } from 'lucide-react'
import { demoAsset } from './assets'
import type { FrameLine, Reviewed, Rule, Supplement } from './types'
import { fileUrl, message, minutes, lastProxyFrame } from './service'
import { Modal, ErrorLine, Spin } from './ui'

type Lookup = { video: string; fps: number; readings: FrameLine[][] }
const cache = new Map<string, Promise<Lookup>>()

export async function sampleLines(name: string, frame: number) {
  if (!/^(?:v[123]|6|14|70|73)$/.test(name)) throw new Error('Unknown example')
  if (!cache.has(name)) {
    cache.set(
      name,
      fetch(demoAsset('./replays/' + name + '.json'))
        .then(async (r) => {
          if (!r.ok) throw new Error('Unreachable frame index')
          return (await r.json()) as Lookup
        })
        .catch((e) => {
          cache.delete(name)
          throw e
        }),
    )
  }
  const run = await cache.get(name)!
  if (run.fps !== 24 || run.video !== name || !Array.isArray(run.readings[frame]))
    throw new Error('Unknown frame')
  return run.readings[frame]
}

export function frameEligible(rule: Rule) {
  return ['screen', 'both', 'either', 'human'].includes(rule.channel)
}

export function inWindow(rule: Rule, duration: number, n: number) {
  return (
    rule.window === 'all' ||
    (rule.window === 'first' ? n / 24 < rule.seconds : n / 24 >= duration - rule.seconds)
  )
}

export type FrameDraft = { rule_id: string; frame: number; note: string; revision: number }
export function Reinspect({
  cut,
  initial,
  selected,
  save,
  close,
}: {
  cut: Reviewed
  initial: number
  selected: string
  save: (data: FrameDraft) => Promise<void>
  close: () => void
}) {
  const r = cut.report
  const demo = cut.pid === 'showcase'
  const opts = Object.entries(r.rules).filter(([, rule]) => frameEligible(rule))
  const [rid, setId] = useState(opts.find(([id]) => id === selected)?.[0] || opts[0][0])
  const [frame, go] = useState(initial)
  const [note, setNote] = useState('')
  const [working, busy] = useState(false)
  const [error, fail] = useState('')
  const [mediaReady, ready] = useState(false)
  const preview = useRef<HTMLVideoElement>(null)
  const max = lastProxyFrame(r.meta)
  const already = (cut.supplements || []).some((x) => x.frame === frame && x.rule_id === rid)
  const manual = (cut.supplements || []).length
  const sampled = r.coverage.used.some((t) => Math.round(t * 24) === frame)
  const before = cut.decisions[rid]
  const reopen = !!before && ['confirmed', 'waived'].includes(before.resolution)
  const inRange = inWindow(r.rules[rid], r.meta.duration, frame)
  useEffect(() => {
    const v = preview.current
    if (!v || v.readyState < 1) return
    v.currentTime = (frame + 0.18) / 24
  }, [frame])
  return (
    <Modal
      title="补查这一帧"
      onClose={close}
      locked={working}
      hint={
        demo
          ? '演示读取该帧预先实跑的 OCR 记录。补查仅在本页模拟，不计入初检。'
          : '对暂停的代理帧单独执行 OCR，附上截图和你的说明。记录会留在本版，不改写初检。'
      }
    >
      <div className="singleFrame">
        <video
          ref={preview}
          src={fileUrl(cut, 'proxy.mp4')}
          preload="auto"
          muted
          playsInline
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = (frame + 0.18) / 24
          }}
          onSeeked={() => ready(true)}
          onError={() => {
            ready(false)
            fail('无法读取代理画面，请重试。')
          }}
          aria-label="补查画面"
        />
        <div>
          <span className="overline">24 FPS　审阅代理</span>
          <h3>
            F{String(frame).padStart(4, '0')} <span>{minutes(frame / 24)}</span>
          </h3>
          <p>{sampled ? '初检选过这帧' : '初检未选择这帧'}</p>
          <div className="inline">
            <button
              className="smallBtn"
              aria-label="补查上一帧"
              disabled={working || frame === 0}
              onClick={() => {
                ready(false)
                go(frame - 1)
              }}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              className="smallBtn"
              aria-label="补查下一帧"
              disabled={working || frame >= max}
              onClick={() => {
                ready(false)
                go(frame + 1)
              }}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>
      <label className="field">
        关联验收要求
        <select value={rid} disabled={working} onChange={(e) => setId(e.target.value)}>
          {opts.map(([id, rule]) => (
            <option key={id} value={id}>
              {rule.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        补查原因
        <textarea
          value={note}
          rows={2}
          maxLength={250}
          disabled={working}
          placeholder="例如，转场前出现第二个价签，核对是否为原价"
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {!inRange && <p className="warn">这一帧在要求的时段之外，记录会标为仅供定位。</p>}
      {reopen && <p className="warn">已有的通过或豁免意见将存档，这一项需要重新复核。</p>}
      {already && <p className="warn">该要求已经补查过这一帧。请在清单中查看或换一帧。</p>}
      <p className="hint">已补查 {manual} / 12 帧。新增证据须复核并填写依据，提交后保留补查记录。</p>
      <ErrorLine text={error} />
      <div className="actions">
        <button className="btn" onClick={close} disabled={working}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!mediaReady || already || working || note.trim().length < 2 || manual >= 12}
          onClick={async () => {
            busy(true)
            fail('')
            try {
              await save({ rule_id: rid, frame, note: note.trim(), revision: cut.revision })
              close()
            } catch (e) {
              fail(message(e))
            } finally {
              busy(false)
            }
          }}
        >
          {working ? (
            <Spin text="正在读取" />
          ) : (
            <>
              <ScanSearch size={16} />
              补查并记录
            </>
          )}
        </button>
      </div>
    </Modal>
  )
}

export function ExtraCards({
  items,
  cut,
  go,
}: {
  items: Supplement[]
  cut: Reviewed
  go: (t: number) => void
}) {
  if (!items.length) return null
  return (
    <div className="extraCards">
      {[...items].reverse().map((x) => (
        <div key={x.id} className="extraObservation">
          <div className="spread">
            <button className="quiet" onClick={() => go((x.frame + 0.18) / 24)}>
              <ScanSearch size={15} /> 人工补查 · F{x.frame} · {minutes(x.time)}
            </button>
            {cut.pid !== 'showcase' && (
              <a
                className="quiet"
                target="_blank"
                rel="noreferrer"
                href={'/api/versions/' + cut.id + '/supplements/' + x.id + '/image'}
              >
                截图
                <ExternalLink size={12} />
              </a>
            )}
          </div>
          <p>
            {x.actor} · {x.note}
          </p>
          <p className="extraText">
            {x.lines.length ? 'OCR　' + x.lines.map((o) => o.text).join(' / ') : '该帧未读到文字，请人工查看。'}
          </p>
          {!x.in_window && <small>窗口外，仅供定位</small>}
          {x.superseded && (
            <details>
              <summary>查看补查前的复核意见</summary>
              <p>
                {x.superseded.actor} · {x.superseded.resolution === 'confirmed' ? '确认满足' : '例外放行'} ·{' '}
                {x.superseded.note || '无附注'}
              </p>
            </details>
          )}
        </div>
      ))}
    </div>
  )
}

export function LabReading({ sample, frame, stop }: { sample: string; frame: number; stop: () => void }) {
  const [result, show] = useState<{ frame: number; lines: FrameLine[] } | null>()
  const [error, fail] = useState(false)
  const [busy, pending] = useState(false)
  return (
    <div className="labRead">
      <button
        className="quiet"
        disabled={busy}
        onClick={async () => {
          stop()
          pending(true)
          fail(false)
          try {
            show({ frame, lines: await sampleLines(sample, frame) })
          } catch {
            fail(true)
          } finally {
            pending(false)
          }
        }}
      >
        <ScanSearch size={15} />
        {busy ? '读取中' : '补读当前帧'} · F{frame}
      </button>
      {result?.frame === frame ? (
        <p>
          <b>{result.lines.map((l) => l.text).join(' / ') || '该帧未读到文字'}</b>　·　额外 OCR 回放，不计入 8
          次初检。
        </p>
      ) : (
        <p>{error ? '读取失败，请稍后重试。' : '查看该帧预先实跑的 OCR，初检分数保持不变。'}</p>
      )}
    </div>
  )
}
