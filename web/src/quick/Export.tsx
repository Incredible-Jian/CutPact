import { useState } from 'react'
import { FileOutput, Save, MessagesSquare } from 'lucide-react'
import { Invite } from './Invite'
import { workJSON } from './work'
import { ErrorLine, Spin } from '../ui'
import { ticketJSON } from './ticket'
import { Captions, Check, ClipboardCopy, Download, FileCode2, FileText, LockKeyhole } from 'lucide-react'
import { Modal } from '../ui'
import { download, recordJSON, reportHTML, sendText, srt, followupCount } from './report'
import type { RecordSet } from './report'
export function Export({ data, file, close }: { data: RecordSet; file: File; close: () => void }) {
  const [saving, save] = useState(false)
  const [invite, setInvite] = useState(false)
  const [failure, fail] = useState('')
  const [pictures, setPictures] = useState(true)
  const [copied, copy] = useState(0)
  const task = followupCount(data)
  const msg = sendText(data)
  const name = 'CutPact-V' + data.version
  if (invite) return <Invite data={data} file={file} back={() => setInvite(false)} close={close} />
  return (
    <Modal
      title="交付复核清单"
      onClose={close}
      locked={saving}
      hint={
        '列出 ' +
        data.checks.length +
        ' 项核对，' +
        (data.pins?.length ? data.pins.length + ' 条人工批注，' : '') +
        '共 ' +
        task +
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
            随报告附上识别与人工批注的缩略图
          </label>
        </div>
        <button disabled={saving} onClick={() => setInvite(true)}>
          <MessagesSquare size={20} />
          <span>
            <b>生成客户核对单</b>
            <small>勾选问题，收回多人的逐条意见。默认不含图片</small>
          </span>
          <Download size={17} />
        </button>
        <button
          disabled={saving}
          onClick={async () => {
            save(true)
            fail('')
            try {
              download(await workJSON(data, file), name + '-work.json', 'application/json;charset=utf-8')
            } catch {
              fail('无法保存草稿。可先导出复核报告，再检查可用内存。')
            } finally {
              save(false)
            }
          }}
        >
          <Save size={20} />
          <span>
            <b>{saving ? <Spin text="正在核对原片" /> : '保存本版草稿'}</b>
            <small>留给自己续审。含意见、批注和原片指纹，不含截图或字幕正文</small>
          </span>
          <Download size={17} />
        </button>
        {failure && <ErrorLine text={failure} />}
        <button
          onClick={() => download(ticketJSON(data), name + '-recheck.json', 'application/json;charset=utf-8')}
        >
          <FileOutput size={20} />
          <span>
            <b>保存下次复查单</b>
            <small>下次导入要求和提示状态，不含复核意见与画面批注</small>
          </span>
          <Download size={17} />
        </button>
        {!data.session.poster && (
          <button
            disabled={!task}
            onClick={() =>
              download('\ufeff' + srt(data), name + '-changes.srt', 'application/x-subrip;charset=utf-8')
            }
          >
            <Captions size={20} />
            <span>
              <b>剪辑标记 · SRT</b>
              <small>{task ? '只标注待跟进的时间点，放在单独的参考轨' : '当前没有待跟进的时间点'}</small>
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
            <small>要求、画面文字、转写、复核意见与批注坐标，不含截图</small>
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
