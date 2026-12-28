import { useState } from 'react'
import { ArrowLeft, Check, ClipboardList, FileText } from 'lucide-react'
import { Modal, ErrorLine } from '../ui'
import { explain } from './analyze'
import { draftBrief, applyDraft, label } from './brief'
import type { Draft } from './brief'
import type { Brief } from './types'

const example =
  '到手价 39 元。\n片头 3 秒必须出现“青柚”。\n片尾保留“立即选购”。\n不要出现“全网最低”。\n最好保留气泡升起的镜头。'
export function Paste({ brief, poster, apply }: { brief: Brief; poster: boolean; apply: (v: Brief) => void }) {
  const [open, show] = useState(false)
  const [raw, set] = useState('')
  const [rows, update] = useState<Draft[]>([])
  const [selected, select] = useState<boolean[]>([])
  const [error, fail] = useState('')
  function close() {
    show(false)
    fail('')
    update([])
    set('')
    select([])
  }
  function prepare() {
    try {
      const list = draftBrief(raw, poster)
      if (!list.length) throw Error('请粘贴商单原文。')
      update(list)
      select(list.map((r) => !!r.field))
      fail('')
    } catch (e) {
      fail(explain(e, '无法整理这段内容。'))
    }
  }
  const manual = rows.filter((r) => !r.field).length
  function commit() {
    try {
      const proposal = applyDraft(rows, selected, brief, poster)
      apply(proposal)
      close()
    } catch (e) {
      fail(explain(e, '暂时无法应用这些字段，请手动填写。'))
    }
  }
  return (
    <>
      <button className="quiet" onClick={() => show(true)}>
        <ClipboardList size={16} />
        粘贴商单
      </button>
      {open && (
        <Modal
          title="从商单填写要求"
          onClose={close}
          hint={
            rows.length
              ? '请逐条核对原句。只替换勾选字段，未勾选的原有设置会保留。'
              : '每行一条要求，文案请加引号。用本机规则整理，文字不会发给在线模型。'
          }
        >
          <div className="qc-paste">
            {!rows.length ? (
              <>
                <textarea
                  rows={8}
                  aria-label="商单原文"
                  maxLength={4800}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={example}
                  value={raw}
                  onChange={(e) => {
                    set(e.target.value)
                    fail('')
                  }}
                />
                <div className="qc-paste-foot">
                  <button className="quiet" onClick={() => set(example)}>
                    <FileText size={15} />
                    试用示例商单
                  </button>
                  <small>{raw.length} / 4800</small>
                </div>
                <ErrorLine text={error} />
                <button className="btn primary fullWidth" disabled={!raw.trim()} onClick={prepare}>
                  整理并核对
                </button>
              </>
            ) : (
              <>
                <div className="qc-draft">
                  {rows.map((r, i) => (
                    <label key={i} className={!r.field ? 'manual' : ''}>
                      {r.field ? (
                        <input
                          type="checkbox"
                          checked={!!selected[i]}
                          onChange={() => select(selected.map((v, j) => (i === j ? !v : v)))}
                        />
                      ) : (
                        <FileText size={16} />
                      )}
                      <span>
                        {r.source}
                        <b>
                          {r.field ? label[r.field] + ' · ' + r.values.join('，') : '人工核对 · ' + r.reason}
                        </b>
                      </span>
                    </label>
                  ))}
                </div>
                {manual > 0 && <p>{manual} 条保留给人工核对。请另行记录，未识别的原文不会进入快检清单。</p>}
                <ErrorLine text={error} />
                <div className="qc-confirm">
                  <button
                    className="btn"
                    onClick={() => {
                      update([])
                      fail('')
                    }}
                  >
                    <ArrowLeft size={14} />
                    编辑原文
                  </button>
                  <button className="btn primary" disabled={!selected.some(Boolean)} onClick={commit}>
                    <Check size={15} />
                    应用 {selected.filter(Boolean).length} 条
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
