import { useState } from 'react'
import {
  Archive,
  ArrowDownToLine,
  CheckCircle2,
  ChevronRight,
  Clipboard,
  FileJson2,
  FileSpreadsheet,
  Subtitles,
  RefreshCcw,
  Undo2,
} from 'lucide-react'
import { clsx } from 'clsx'
import type { Finding, Reviewed, Verdict, Vote } from './types'
import { download, message, minutes, risk, sources, status, titleOf, voteNames } from './service'
import { ErrorLine, Modal, Spin } from './ui'

export function DecisionDialog({
  cut,
  f,
  onClose,
  save,
  blocked,
}: {
  cut: Reviewed
  f: Finding
  onClose: () => void
  save: (value: Vote['resolution'], note: string) => Promise<void>
  blocked: boolean
}) {
  const current = cut.decisions[f.rule_id]
  const [value, setValue] = useState<Vote['resolution']>(
    current?.resolution || (f.status === 'conflict' || blocked ? 'fix' : 'confirmed'),
  )
  const [note, setNote] = useState(current?.note || '')
  const [working, setWork] = useState(false)
  const [error, setError] = useState('')
  const choices = [
    ...(f.status !== 'conflict' && !blocked ? ['confirmed' as const] : []),
    'fix' as const,
    ...(!blocked ? ['waived' as const] : []),
    ...(current ? ['reset' as const] : []),
  ]
  const extras = (cut.supplements || []).filter((x) => x.rule_id === f.rule_id)
  const needsNote = value !== 'reset' && (risk(f) || value !== 'confirmed' || extras.length > 0)
  async function commit() {
    setWork(true)
    setError('')
    try {
      await save(value, note.trim())
      onClose()
    } catch (e) {
      setError(message(e))
    } finally {
      setWork(false)
    }
  }
  return (
    <Modal
      title="填写复核结论"
      onClose={onClose}
      locked={working}
      hint={
        cut.pid === 'showcase'
          ? '仅在当前页面模拟，刷新后重置。'
          : blocked
            ? '本工作区启用了双人复核，提交人只能标记需修改或撤回结论。'
            : '人工决定会独立记录，保留机器初检结果。'
      }
    >
      <div className="summaryBox">
        <h3>{titleOf(f, cut.report.rules[f.rule_id])}</h3>
        <p>{f.reason}</p>
        {extras.map((x) => (
          <p key={x.id}>
            <b>
              补查 F{x.frame} · {minutes(x.time)}
            </b>
            　{x.note}　{!x.in_window ? '窗口外，仅供定位' : ''}
            <br />
            {x.lines.map((line) => line.text).join(' / ') || '未读到文字'}
          </p>
        ))}
      </div>
      <div className="choices">
        {choices.map((k) => (
          <button key={k} className={clsx({ on: value === k })} onClick={() => setValue(k)}>
            {{ confirmed: '确认满足', fix: '要求修改', waived: '例外放行', reset: '撤回结论' }[k]}
          </button>
        ))}
      </div>
      {value !== 'reset' && (
        <label className="field">
          复核说明{!needsNote && '（选填）'}
          <textarea
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              value === 'fix'
                ? '写明哪一处、需要如何调整'
                : value === 'waived'
                  ? '记录例外依据，以及由谁确认'
                  : '简述原片中的依据'
            }
          />
        </label>
      )}
      <ErrorLine text={error} />
      <div className="actions">
        <button className="btn" onClick={onClose} disabled={working}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={working || (needsNote && note.trim().length < 2)}
          onClick={commit}
        >
          {working ? <Spin /> : '保存结论'}
        </button>
      </div>
    </Modal>
  )
}

export function blocking(cut: Reviewed) {
  return Object.entries(cut.report.rules).filter(([k, r]) => {
    const action = cut.decisions[k]?.resolution
    return (
      action === 'fix' ||
      ((r.severity === 'blocking' || cut.supplements?.some((x) => x.rule_id === k)) &&
        !['confirmed', 'waived'].includes(action))
    )
  })
}
export function CloseDialog({
  cut,
  onClose,
  save,
  blocked,
}: {
  cut: Reviewed
  onClose: () => void
  save: (value: Verdict, note: string) => Promise<void>
  blocked: boolean
}) {
  const missing = blocking(cut).length
  const [result, setResult] = useState<Verdict>(missing || blocked ? 'returned' : 'approved')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [working, setWork] = useState(false)
  return (
    <Modal
      title={'提交 V' + cut.n + ' 审阅结果'}
      onClose={onClose}
      locked={working}
      hint={
        cut.pid === 'showcase'
          ? '样片支持模拟退回与批准，刷新即可恢复。'
          : '提交后本版将锁定，再次验收请上传新版本。'
      }
    >
      <div className="choices">
        <button className={result === 'returned' ? 'on' : ''} onClick={() => setResult('returned')}>
          <Undo2 size={16} />
          退回修改
        </button>
        <button
          className={result === 'approved' ? 'on' : ''}
          disabled={!!missing || blocked}
          onClick={() => setResult('approved')}
        >
          <CheckCircle2 size={16} />
          批准交付
        </button>
      </div>
      {(!!missing || blocked) && (
        <p className="warn">
          {blocked
            ? '双人复核开启，请由另一位审核人批准。'
            : '还有 ' + missing + ' 项未确认或需修改。可先退回，处理完成后再送审。'}
        </p>
      )}
      <label className="field">
        审阅意见
        <textarea
          rows={4}
          maxLength={500}
          placeholder={result === 'returned' ? '请在新版本中修改以下内容…' : '已核对商单与原片，说明交付依据…'}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <ErrorLine text={error} />
      <div className="actions">
        <button className="btn" disabled={working} onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={working || note.trim().length < 2}
          onClick={async () => {
            setWork(true)
            setError('')
            try {
              await save(result, note.trim())
              onClose()
            } catch (e) {
              setError(message(e))
            } finally {
              setWork(false)
            }
          }}
        >
          {working ? <Spin /> : result === 'returned' ? '确定退回' : '确定批准'}
        </button>
      </div>
    </Modal>
  )
}

function memo(cut: Reviewed) {
  const r = cut.report
  const rows = r.findings.filter(
    (f) =>
      cut.decisions[f.rule_id]?.resolution === 'fix' ||
      (!cut.decisions[f.rule_id] && (risk(f) || cut.supplements?.some((x) => x.rule_id === f.rule_id))),
  )
  const head = [
    r.contract.name + ' · V' + cut.n + ' 修改清单',
    cut.filename,
    cut.pid === 'showcase' ? '【样片演示】' : '',
    cut.review_note || '',
  ].filter(Boolean)
  const notes = rows.map((f, i) => {
    const items = f.evidence.map((k) => r.evidence[k])
    const points = items
      .slice(0, 3)
      .map((e) => minutes(e.start) + ' ' + sources[e.source] + '「' + e.text + '」')
      .join(' / ')
    return [
      i + 1 + '. ' + r.rules[f.rule_id].label + '（' + status[f.status] + '）',
      f.reason,
      points,
      ...(cut.supplements || [])
        .filter((x) => x.rule_id === f.rule_id)
        .map(
          (x) =>
            minutes(x.time) +
            ' 人工补查 F' +
            x.frame +
            ' · ' +
            x.note +
            (!x.in_window ? '（窗口外，仅供定位）' : ''),
        ),
      cut.decisions[f.rule_id]?.note || f.action,
    ]
      .filter(Boolean)
      .join('\n')
  })
  return head.join('\n') + '\n\n' + (notes.length ? notes.join('\n\n') : '暂未列出需修改的内容。仍需人工核对。')
}
function csv(cut: Reviewed) {
  const r = cut.report
  const lines = [['规则', '机器结果', '时间', '来源', '线索', '人工决定', '说明']]
  for (const f of r.findings) {
    const vote = cut.decisions[f.rule_id]
    for (const key of f.evidence.length ? f.evidence : ['']) {
      const e = r.evidence[key]
      lines.push([
        r.rules[f.rule_id].label || '',
        status[f.status],
        e ? minutes(e.start) : '',
        e ? sources[e.source] : '',
        e?.text || '',
        vote ? voteNames[vote.resolution] : '',
        vote?.note || '',
      ])
    }
  }
  for (const x of cut.supplements || []) {
    const vote = cut.decisions[x.rule_id]
    lines.push([
      r.rules[x.rule_id].label || '',
      x.in_window ? '人工指定补查' : '人工补查 · 窗口外',
      minutes(x.time),
      '画面 F' + x.frame,
      x.lines.map((l) => l.text).join(' / '),
      vote ? voteNames[vote.resolution] : '',
      x.note + (vote?.note ? ' · ' + vote.note : ''),
    ])
  }
  return (
    '\uFEFF' +
    lines
      .map((line) =>
        line.map((x) => '"' + (/^[\s]*[=+@-]/.test(x) ? "'" : '') + x.replaceAll('"', '""') + '"').join(','),
      )
      .join('\r\n')
  )
}
export function ExportDialog({ cut, onClose }: { cut: Reviewed; onClose: () => void }) {
  const demo = cut.pid === 'showcase'
  const [copied, setCopied] = useState(false)
  const text = memo(cut)
  const name = 'CutPact-V' + cut.n
  const options = [
    {
      kind: 'zip',
      label: '离线审阅包',
      note: '含 HTML 报告、证据截图、JSON、CSV、SRT 与校验清单',
      icon: Archive,
    },
    {
      kind: 'srt',
      label: '审片字幕轨',
      note: 'SRT · 在剪辑时间线上查看待修改位置，交付前移除此轨',
      icon: Subtitles,
    },
    { kind: 'csv', label: '剪辑标记表', note: 'CSV · 每条证据定位到对应时码', icon: FileSpreadsheet },
    { kind: 'json', label: '机器可读报告', note: 'JSON · 条款、证据、执行轨迹和复核结论', icon: FileJson2 },
  ]
  return (
    <Modal
      title="导出与交接"
      hint={
        demo
          ? '样片支持本地导出。自托管工作区还可生成含截图和校验清单的离线包。'
          : '交接文件可能包含商单、原片截图和审阅信息，请只发送给有权查看的人。'
      }
      onClose={onClose}
    >
      <div className="rows">
        {options
          .filter((o) => !demo || !['zip', 'srt'].includes(o.kind))
          .map(({ kind, label, note, icon: Icon }) => {
            const body = (
              <>
                <Icon size={19} />
                <div>
                  <strong>{label}</strong>
                  <p>{note}</p>
                </div>
                <ArrowDownToLine size={17} />
              </>
            )
            return demo ? (
              <button
                className="rowText"
                key={kind}
                onClick={() =>
                  kind === 'csv'
                    ? download(name + '.csv', csv(cut), 'text/csv;charset=utf-8')
                    : download(name + '.json', JSON.stringify({ demo: true, version: cut }, null, 2))
                }
              >
                {body}
              </button>
            ) : (
              <a key={kind} className="rowText" href={'/api/versions/' + cut.id + '/export/' + kind} download>
                {body}
              </a>
            )
          })}
      </div>
      <div className="spread memoTitle">
        <h3>发给剪辑师</h3>
        <button
          className="quiet"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              setCopied(true)
            } catch {
              download(name + '.txt', text, 'text/plain;charset=utf-8')
            }
          }}
        >
          {copied ? <CheckCircle2 size={14} /> : <Clipboard size={14} />}
          {copied ? '已复制' : '复制修改清单'}
        </button>
      </div>
      <pre className="briefText memo">{text}</pre>
      <div className="actions">
        <button className="btn" onClick={() => download(name + '.txt', text, 'text/plain;charset=utf-8')}>
          另存为 TXT <ChevronRight size={14} />
        </button>
      </div>
    </Modal>
  )
}
export function Closed({ cut, reset }: { cut: Reviewed; reset: () => void }) {
  return (
    <div className="closed">
      <div>
        <b>
          {cut.status === 'approved' ? '已批准' : '已退回'} · {cut.reviewer}
        </b>
        <p>{cut.review_note}</p>
      </div>
      {cut.pid === 'showcase' && (
        <button className="quiet" onClick={reset}>
          <RefreshCcw size={14} />
          重置
        </button>
      )}
    </div>
  )
}
