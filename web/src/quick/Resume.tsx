import { useRef, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { ErrorLine, Modal, Spin } from '../ui'
import type { Clip } from './types'
import { readWork } from './work'
import type { Work } from './work'
import { BriefFields } from './BriefFields'
import { explain } from './analyze'
export function Resume({ clip, apply }: { clip: Clip; apply: (work: Work) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, busy] = useState(false)
  const [failure, fail] = useState('')
  const [work, preview] = useState<Work>()
  async function load(file?: File) {
    if (!file) return
    fail('')
    busy(true)
    try {
      preview(await readWork(file, clip))
    } catch (e) {
      fail(explain(e, '无法打开草稿。请检查文件与浏览器可用内存。'))
    } finally {
      busy(false)
    }
  }
  return (
    <div className="qc-import">
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="从本机打开工作草稿"
        onChange={(e) => {
          void load(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button className="quiet" disabled={reading} onClick={() => input.current?.click()}>
        {reading ? (
          <Spin text="核对素材" />
        ) : (
          <>
            <FolderOpen size={16} />
            打开本版草稿
          </>
        )}
      </button>
      {failure && <ErrorLine text={failure} />}
      {work && (
        <Modal
          title={'继续审第 ' + work.ticket.prior.version + ' 版？'}
          onClose={() => preview(undefined)}
          hint="已核对本机文件内容。草稿可以被编辑，请确认来源可信。不会沿用旧的识别结果。"
        >
          <BriefFields value={work.ticket.spec} change={() => {}} poster={clip.poster} locked />
          <p>
            有 {work.marks.length} 条复核记录、{work.annotations.length} 条批注和 {work.extra.length}{' '}
            个补查时刻。将重新运行本机检查。依据改变的项目需重新判断。
            {work.subtitles ? '请另外选回这版字幕。' : ''}
          </p>
          <div className="qc-confirm">
            <button className="btn" onClick={() => preview(undefined)}>
              取消
            </button>
            <button className="btn primary" onClick={() => apply(work)}>
              使用这份草稿
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
