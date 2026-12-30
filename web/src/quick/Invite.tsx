import { useMemo, useState } from 'react'
import { ArrowLeft, Check, CheckCheck, ClipboardCopy, Download, FileJson, LockKeyhole } from 'lucide-react'
import { ErrorLine, Modal, Spin } from '../ui'
import { download } from './report'
import type { RecordSet } from './report'
import { timeOf } from './media'
import { makeSheet, offerItems, pickSubjects, sheetCode } from './exchange'
import type { RequestSheet } from './exchange'

export const feedbackURL = 'https://incredible-jian.github.io/CutPact/#feedback'
export const requestName = (s: RequestSheet) => 'CutPact-V' + s.version + '-' + sheetCode(s) + '-request.json'
export const saveRequest = (s: RequestSheet) =>
  download(JSON.stringify(s), requestName(s), 'application/json;charset=utf-8')

export function Invite({
  data,
  file,
  back,
  close,
}: {
  data: RecordSet
  file: File
  back: () => void
  close: () => void
}) {
  const offers = useMemo(() => offerItems(data), [data])
  const initial = offers.flatMap((v, i) => (v.initial ? [i] : []))
  const [chosen, choose] = useState(initial)
  const [photos, attach] = useState(false)
  const [notes, include] = useState(false)
  const [link, allowReplay] = useState(false)
  const [saved, ready] = useState<RequestSheet>()
  const [busy, wait] = useState(false)
  const [failure, fail] = useState('')
  const [copied, copy] = useState(false)
  const selected = pickSubjects(offers, chosen, photos, notes)
  const pictures = selected.filter((i) => i.image).length
  async function prepare() {
    wait(true)
    fail('')
    try {
      const sheet = await makeSheet(
        data.version,
        data.session.duration,
        data.session.poster,
        selected,
        link ? file : undefined,
      )
      ready(sheet)
      saveRequest(sheet)
    } catch (e) {
      fail(
        e instanceof Error && /[一-龥]/.test(e.message)
          ? e.message
          : '暂时无法生成核对单，请关闭附图或减少条目后重试。',
      )
    } finally {
      wait(false)
    }
  }
  if (saved) {
    const id = sheetCode(saved)
    const msg =
      '这是第 ' +
      saved.version +
      ' 版的 ' +
      saved.items.length +
      ' 项核对内容（单号 ' +
      id +
      '）。请在电脑浏览器打开 ' +
      feedbackURL +
      ' ，选择随消息发来的 ' +
      requestName(saved) +
      '，逐项回复后把下载的回复 JSON 发回给我即可。不需要注册或上传原片。' +
      (saved.media ? '如果你有送审原件，可以在本机选中同一文件，核对版本后直接回看。' : '')
    return (
      <Modal title="核对单已生成" onClose={close}>
        <div className="cp-send">
          <div className="cp-done">
            <CheckCheck size={22} />
            <div>
              <strong>
                第 {saved.version} 版 · 单号 {id}
              </strong>
              <p>
                {saved.items.length} 个核对项 · {pictures} 张缩略图
              </p>
            </div>
          </div>
          <ol>
            <li>
              <strong>保留这份原件。</strong>发给不同的人时请发同一份文件，重新生成会换单号。
            </li>
            <li>将下载的核对单和下面的说明发给对方。请先确认其中的内容可以分享。</li>
            <li>收齐回复后，在帧契首页点「客户核对」，打开刚才保留的原件，再点「汇总回复」。</li>
          </ol>
          <label className="cp-msg">
            随核对单发送的说明
            <textarea readOnly rows={5} value={msg} onFocus={(e) => e.target.select()} />
          </label>
          <div className="cp-btns">
            <button className="btn" onClick={() => saveRequest(saved)}>
              <Download size={16} />
              再次下载同一份
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(msg)
                  copy(true)
                  fail('')
                } catch {
                  fail('请选中上方说明，使用系统复制功能。')
                }
              }}
            >
              {copied ? <Check size={16} /> : <ClipboardCopy size={16} />}
              {copied ? '已复制说明' : '复制发送说明'}
            </button>
          </div>
          <ErrorLine text={failure} />
          <button className="cp-text" onClick={close}>
            回到审片结果
          </button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal
      title="生成客户核对单"
      onClose={close}
      locked={busy}
      hint="只发需要对方回答的内容。初始选择不含人工批注和你的复核留言。"
    >
      <div className="cp-send">
        <div className="cp-picktop">
          <strong>
            已选 {chosen.length} / {offers.length} 项
          </strong>
          <button className="cp-text" disabled={busy} onClick={() => choose(initial)}>
            恢复初始选择
          </button>
        </div>
        <div className="cp-choices">
          {offers.map(({ item, manual }, i) => (
            <label key={i} className={chosen.includes(i) ? 'on' : ''}>
              <input
                type="checkbox"
                disabled={busy}
                checked={chosen.includes(i)}
                onChange={(e) => choose(e.target.checked ? [...chosen, i] : chosen.filter((j) => j !== i))}
              />
              <span>
                <strong>{item.heading}</strong>
                <small>
                  {data.session.poster ? '封面' : timeOf(item.at)} ·{' '}
                  {manual ? '将分享批注原文及位置' : '核对说明'}
                </small>
                <span>{item.context}</span>
                {notes && item.guidance && <small>发起方留言 · {item.guidance}</small>}
              </span>
              {photos && item.image && chosen.includes(i) && <img alt="" src={item.image} />}
            </label>
          ))}
        </div>
        <div className="cp-options">
          <label>
            <input
              type="checkbox"
              checked={photos}
              disabled={busy}
              onChange={(e) => attach(e.target.checked)}
            />
            附上选中条目的画面缩略图
          </label>
          <label>
            <input
              type="checkbox"
              checked={notes}
              disabled={busy}
              onChange={(e) => include(e.target.checked)}
            />
            附上我在核对项写的留言
          </label>
          <label>
            <input
              type="checkbox"
              checked={link}
              disabled={busy}
              onChange={(e) => allowReplay(e.target.checked)}
            />
            附上本单专用校验值，允许对方用手里的同一份原件回看
          </label>
        </div>
        <p className="cp-lock">
          <LockKeyhole size={15} />
          不含原片、文件名或完整转写。选中的文字、时间点和附图将可被收件人查看。核对单与回复只供沟通，不代替签核。
        </p>
        <ErrorLine text={failure} />
        <div className="cp-btns">
          <button className="btn" disabled={busy} onClick={back}>
            <ArrowLeft size={16} />
            返回
          </button>
          <button className="btn primary" disabled={!chosen.length || busy} onClick={prepare}>
            {busy ? (
              <Spin text="正在准备" />
            ) : (
              <>
                <FileJson size={17} />
                下载核对单 · {chosen.length} 项
              </>
            )}
          </button>
        </div>
      </div>
    </Modal>
  )
}
