import { useRef, useState } from 'react'
import { FileInput, RotateCcw, Check } from 'lucide-react'
import { Modal, ErrorLine } from '../ui'
import { explain } from './analyze'
import { BriefFields } from './BriefFields'
import { parseTicket } from './ticket'
import type { Ticket } from './ticket'

export function ImportTicket({ poster, apply }: { poster: boolean; apply: (value: Ticket) => void }) {
  const [failure, fail] = useState('')
  const [data, set] = useState<Ticket>()
  const input = useRef<HTMLInputElement>(null)
  async function load(file?: File) {
    if (!file) return
    try {
      if (file.size > 65536) throw Error('复查单超过 64 KB。请选择单独导出的 recheck.json 文件。')
      const value = parseTicket(await file.text(), poster)
      fail('')
      set(value)
    } catch (e) {
      fail(explain(e, '本机无法读取复查单。'))
    }
  }
  return (
    <div className="qc-import">
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="从本机导入复查单"
        onChange={(e) => {
          void load(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button className="quiet" type="button" onClick={() => input.current?.click()}>
        <FileInput size={16} />
        导入上版复查单
      </button>
      {failure && <ErrorLine text={failure} />}
      {data && (
        <Modal
          title={'对比第 ' + data.prior.version + ' 版？'}
          onClose={() => set(undefined)}
          hint="只沿用本地文件中的检查要求和上版提示状态。复查单可以被编辑，请先核对来源。"
        >
          <BriefFields value={data.spec} change={() => {}} poster={poster} locked />
          <p>
            已记录 {data.prior.checks.length} 项。{data.prior.hadVoice ? '上版有口播转写。' : ''}
            {data.prior.hadCaptions ? '请另外导入新版字幕。' : ''}本次会重新识别所选素材。
          </p>
          <div className="qc-confirm">
            <button className="btn" onClick={() => set(undefined)}>
              <RotateCcw size={14} />
              取消
            </button>
            <button
              className="btn primary"
              onClick={() => {
                apply(data)
                set(undefined)
              }}
            >
              <Check size={14} />
              沿用要求
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
