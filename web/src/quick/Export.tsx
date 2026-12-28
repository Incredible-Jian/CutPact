import { useState } from 'react'
import { FileOutput } from 'lucide-react'
import { ticketJSON } from './ticket'
import { Captions, Check, ClipboardCopy, Download, FileCode2, FileText, LockKeyhole } from 'lucide-react'
import { Modal } from '../ui'
import { download, recordJSON, reportHTML, sendText, srt, todo } from './report'
import type { RecordSet } from './report'
export function Export({ data, close }: { data: RecordSet; close: () => void }) {
  const [pictures, setPictures] = useState(true)
  const [copied, copy] = useState(0)
  const task = todo(data)
  const msg = sendText(data)
  const name = 'CutPact-V' + data.version
  return (
    <Modal
      title="交付复核清单"
      onClose={close}
      hint={
        '列出 ' +
        data.checks.length +
        ' 项核对，其中 ' +
        task.length +
        ' 项待跟进。导出文件不包含原片或原文件名。'
      }
    >
      <div className="qc-export">
        <div>
          <button
            onClick={() =>
              download(reportHTML(data, pictures), name + '-review.html', 'text/html;charset=utf-8')
            }
          >
            <FileText size={20} />
            <span>
              <b>下载复核报告</b>
              <small>可离线打开，也可打印为 PDF</small>
            </span>
            <Download size={17} />
          </button>
          <label>
            <input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} />
            随报告附上命中画面的缩略图
          </label>
        </div>
        <button
          onClick={() => download(ticketJSON(data), name + '-recheck.json', 'application/json;charset=utf-8')}
        >
          <FileOutput size={20} />
          <span>
            <b>保存下次复查单</b>
            <small>下次选好新版素材后导入。只含规则、提示状态及哪些项要求修改</small>
          </span>
          <Download size={17} />
        </button>
        {!data.session.poster && (
          <button
            disabled={!task.length}
            onClick={() =>
              download('\ufeff' + srt(data), name + '-changes.srt', 'application/x-subrip;charset=utf-8')
            }
          >
            <Captions size={20} />
            <span>
              <b>剪辑标记 · SRT</b>
              <small>{task.length ? '只标注待跟进的时间点，放在单独的参考轨' : '当前没有待跟进的时间点'}</small>
            </span>
            <Download size={17} />
          </button>
        )}
        <button
          onClick={() => download(recordJSON(data), name + '-audit.json', 'application/json;charset=utf-8')}
        >
          <FileCode2 size={20} />
          <span>
            <b>检查数据 · JSON</b>
            <small>要求、画面文字、转写和复核意见，不含截图</small>
          </span>
          <Download size={17} />
        </button>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(msg)
              copy(1)
            } catch {
              copy(2)
            }
          }}
        >
          {copied === 1 ? <Check size={20} /> : <ClipboardCopy size={20} />}
          <span>
            <b>{copied === 1 ? '已复制到剪贴板' : '复制给剪辑师'}</b>
            <small>只复制文字，由你决定发给谁</small>
          </span>
        </button>
        {copied === 2 && (
          <label>
            请手动复制以下文字
            <textarea readOnly rows={6} value={msg} onFocus={(e) => e.target.select()} />
          </label>
        )}
        <p>
          <LockKeyhole size={14} />
          导出文件可能含未发布信息，分享前请自行检查。
        </p>
      </div>
    </Modal>
  )
}
