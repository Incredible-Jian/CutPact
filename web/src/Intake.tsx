import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleHelp,
  FilePlus2,
  FileVideo,
  HardDrive,
  ListPlus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  WandSparkles,
} from 'lucide-react'
import { clsx } from 'clsx'
import type { Boot, Contract, Project, Rule, Version } from './types'
import { bytes, call, channelNames, message, sendVideo } from './service'
import { ErrorLine, Modal, Spin } from './ui'

export const sampleBrief =
  '竖屏 9:16。\n时长不超过 15 秒。\n前 3 秒画面出现「青柚」。\n到手价 39 元，画面和口播必须一致。\n画面禁止出现「全网最低」。\n最后 3 秒画面出现「立即选购」。\n连续黑场不超过 0.5 秒。'
const kinds = {
  require: '必须出现',
  avoid: '避免出现',
  price: '成交价格（元）',
  duration: '时长上限（秒）',
  ratio: '视频比例',
  black: '黑场上限（秒）',
  silence: '静音上限（秒）',
  manual: '人工检查',
}
const fileKinds = ['ratio', 'duration', 'black', 'silence']
const fresh = (): Rule => ({
  kind: 'require',
  target: '',
  channel: 'screen',
  window: 'all',
  seconds: 0,
  quote: '',
  severity: 'blocking',
})
export function Intake({
  boot,
  close,
  created,
  template,
}: {
  boot: Boot
  close: () => void
  created: (p: Project) => void
  template?: Contract
}) {
  const [name, setName] = useState(template ? template.name + ' · 副本' : '')
  const [brief, setBrief] = useState(template?.brief || '')
  const [model, setModel] = useState(false)
  const [rules, setRules] = useState<Rule[]>(template?.rules || [])
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [warnings, warn] = useState<string[]>([])
  const [method, setMethod] = useState('')
  const [confirmed, confirm] = useState(false)
  const [edited, setEdited] = useState(!!template)
  const [base, setBase] = useState(template?.brief || '')
  const stale = base.trim() !== brief.trim() && rules.length > 0
  const list = useRef<HTMLDivElement>(null)
  const revise = (next: Rule[]) => {
    setRules(next)
    confirm(false)
    setEdited(true)
  }
  const patch = (idx: number, part: Partial<Rule>) =>
    revise(rules.map((v, i) => (i === idx ? { ...v, ...part } : v)))
  const generate = async () => {
    if (edited && rules.length && !window.confirm('重新解析会覆盖当前编辑的要求，继续吗？')) return
    setWorking(true)
    setError('')
    try {
      const result = await call<{ rules: Rule[]; warnings: string[]; mode: string }>('/compile', {
        text: brief,
        use_model: model,
      })
      if (!result.rules.length) {
        setError('没有可解析的正文，请填写具体要求。')
        return
      }
      setRules(result.rules)
      warn(result.warnings)
      setBase(brief)
      confirm(false)
      setEdited(false)
      setMethod(result.mode === 'model' ? '模型辅助' : result.mode === 'fallback' ? '本地回退' : '本地规则')
      requestAnimationFrame(() => list.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    } catch (e) {
      setError(message(e))
    } finally {
      setWorking(false)
    }
  }
  const create = async () => {
    setWorking(true)
    setError('')
    try {
      const spec = { name: name.trim(), brief: brief.trim(), rules }
      const { id } = await call<{ id: string }>('/projects', spec)
      created({ id, name: spec.name, contract: spec, versions: [] })
    } catch (e) {
      setError(message(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <Modal wide title={template ? '复用商单' : '新建审片项目'} onClose={close} locked={working}>
      <fieldset disabled={working} className="plain">
        <label className="field">
          项目名称
          <input
            autoFocus
            maxLength={90}
            placeholder="例如，青柚气泡水 · 夏日分享装"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="spread formLabel">
          <label htmlFor="brief">商单原文</label>
          <button
            className="quiet"
            onClick={() => {
              setBrief(sampleBrief)
              confirm(false)
              if (!name) setName('青柚气泡水 · 夏日分享装')
            }}
          >
            填入样例
          </button>
        </div>
        <textarea
          id="brief"
          rows={6}
          maxLength={4000}
          placeholder={
            '一行一条，需逐字匹配的文案请加引号。\n前 3 秒画面出现「青柚」。\n到手价 39 元，画面和口播必须一致。'
          }
          value={brief}
          onChange={(e) => {
            setBrief(e.target.value)
            confirm(false)
          }}
        />
        {boot.llm && (
          <label className="checkline">
            <input type="checkbox" checked={model} onChange={(e) => setModel(e.target.checked)} />
            用已配置的语言模型补充解析，未解析的原句将发送给该模型
          </label>
        )}
        <div className="spread actionsRow">
          <p className="hint inline">
            <HardDrive size={15} />
            {model ? '仅发送未解析的原句，视频留在本服务' : '默认在本机解析，所有要求可编辑'}
          </p>
          <button className="btn primary" onClick={generate} disabled={brief.trim().length < 2}>
            <WandSparkles size={16} />
            {rules.length ? '重新解析' : '解析要求'}
          </button>
        </div>
        <div className="spread ruleTitle" ref={list}>
          <h3>
            验收要求 <span>{rules.length} / 24</span>
          </h3>
          <button
            className="quiet"
            disabled={rules.length >= 24}
            onClick={() => {
              if (!rules.length) setBase(brief)
              revise([...rules, fresh()])
            }}
          >
            <ListPlus size={16} />
            手动添加
          </button>
        </div>
        {method && <p className="hint">{method} · 请检查是否遗漏同一句中的其他约束。</p>}
        {warnings.map((w) => (
          <p className="warn" key={w}>
            {w}
          </p>
        ))}
        {stale && (
          <p className="warn">
            原文已变化，请重新解析，或逐条核对后
            <button className="quiet" onClick={() => setBase(brief)}>
              保留当前要求
            </button>
          </p>
        )}
        {rules.map((r, i) => {
          const fixed = fileKinds.includes(r.kind) || r.kind === 'manual'
          return (
            <div className="ruleEditor" key={i}>
              <div className="ruleFields">
                <span className="roundnum">{i + 1}</span>
                <select
                  aria-label={'类型 ' + (i + 1)}
                  value={r.kind}
                  onChange={(e) => {
                    const k = e.target.value as Rule['kind']
                    patch(i, {
                      kind: k,
                      channel: fileKinds.includes(k)
                        ? 'file'
                        : k === 'manual'
                          ? 'human'
                          : fixed
                            ? 'screen'
                            : r.channel,
                      window: 'all',
                      seconds: 0,
                    })
                  }}
                >
                  {Object.entries(kinds).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={'检查目标 ' + (i + 1)}
                  placeholder="目标值"
                  value={r.target}
                  maxLength={150}
                  onChange={(e) => patch(i, { target: e.target.value })}
                />
                <select
                  aria-label={'证据来源 ' + (i + 1)}
                  value={r.channel}
                  onChange={(e) => patch(i, { channel: e.target.value as Rule['channel'] })}
                  disabled={fixed}
                >
                  {Object.entries(channelNames)
                    .filter(([k]) => (fixed ? r.channel === k : !['human', 'file'].includes(k)))
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
                <button
                  className="icon dangerText"
                  title="移除这条"
                  aria-label={'移除 ' + (i + 1)}
                  onClick={() => revise(rules.filter((_, j) => j !== i))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="ruleMore">
                {!fixed && (
                  <>
                    <select
                      value={r.window}
                      aria-label={'时间范围 ' + (i + 1)}
                      onChange={(e) =>
                        patch(i, {
                          window: e.target.value as Rule['window'],
                          seconds: e.target.value === 'all' ? 0 : r.seconds || 3,
                        })
                      }
                    >
                      <option value="all">整片</option>
                      <option value="first">开头</option>
                      <option value="last">片尾</option>
                    </select>
                    {r.window !== 'all' && (
                      <label className="inline">
                        <input
                          aria-label="窗口秒数"
                          type="number"
                          min=".01"
                          max="180"
                          step=".1"
                          value={r.seconds || ''}
                          onChange={(e) => patch(i, { seconds: Number(e.target.value) })}
                        />{' '}
                        秒
                      </label>
                    )}
                  </>
                )}
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={r.severity === 'blocking'}
                    onChange={(e) => patch(i, { severity: e.target.checked ? 'blocking' : 'note' })}
                  />
                  批准前必核
                </label>
              </div>
              {r.quote && <p className="hint">原文 · {r.quote}</p>}
            </div>
          )
        })}
        {rules.length > 0 && (
          <>
            <button className="quiet" disabled={rules.length >= 24} onClick={() => revise([...rules, fresh()])}>
              <Plus size={16} />
              补充一条
            </button>
            <label className="checkline confirmRules">
              <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
              已核对要求与原文。创建后，同一项目的所有版本使用这份清单。
            </label>
          </>
        )}
      </fieldset>
      <ErrorLine text={error} />
      <div className="actions">
        <button className="btn" onClick={close} disabled={working}>
          取消
        </button>
        <button
          className="btn primary"
          onClick={create}
          disabled={
            working ||
            !name.trim() ||
            !rules.length ||
            !confirmed ||
            stale ||
            rules.some((x) => !x.target.trim())
          }
        >
          {working ? (
            <Spin text="处理中" />
          ) : (
            <>
              创建并上传 <ArrowRight size={16} />
            </>
          )}
        </button>
      </div>
    </Modal>
  )
}

export function Upload({
  project,
  boot,
  close,
  done,
}: {
  project: Project
  boot: Boot
  close: () => void
  done: (v: Version) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [working, setWorking] = useState(false)
  const [percent, progress] = useState(0)
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState('')
  const ctrl = useRef<AbortController | null>(null)
  const key = useRef('')
  const choose = (file?: File) => {
    if (!file || working) return
    setError('')
    progress(0)
    setFile(null)
    if (!/\.(mp4|mov|m4v|webm)$/i.test(file.name)) return setError('请选择 MP4、MOV、WebM 或 M4V。')
    if (!file.size || file.size > 250 * 1048576) return setError('文件为空或大于 250 MiB。')
    setFile(file)
    key.current = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  }
  const send = async () => {
    if (!file) return
    ctrl.current = new AbortController()
    setWorking(true)
    setError('')
    try {
      const v = await sendVideo(project.id, file, key.current, progress, ctrl.current.signal)
      done(v)
    } catch (e) {
      setError(message(e))
    } finally {
      setWorking(false)
    }
  }
  const needs = project.contract.rules.some((r) => ['speech', 'both', 'either'].includes(r.channel))
  return (
    <Modal
      title={project.versions.length ? '上传新版本' : '上传第一版视频'}
      onClose={close}
      locked={working}
      hint={project.name + ' · 沿用 ' + project.contract.rules.length + ' 条验收要求'}
    >
      <label
        className={clsx('dropzone', { drag })}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          choose(e.dataTransfer.files[0])
        }}
      >
        <input
          type="file"
          accept=".mp4,.mov,.webm,.m4v"
          aria-label="选择视频"
          disabled={working}
          onChange={(e) => choose(e.target.files?.[0])}
        />
        {file ? <FileVideo size={32} /> : <UploadCloud size={32} />}
        <strong>{file ? file.name : '选择视频，或将文件拖到这里'}</strong>
        <p>
          {file ? bytes(file.size) + ' · 点击重新选择' : 'MP4 / MOV / M4V / WebM · 最长 3 分钟 · 250 MiB 以内'}
        </p>
      </label>
      {working && (
        <div className="progressLine">
          <progress max={100} value={percent} />
          <p>{percent === 100 ? '正在检查视频轨道…' : '正在上传 ' + percent + '%'}</p>
        </div>
      )}
      {needs && !boot.asr && (
        <p className="warn">
          <CircleHelp size={15} />
          未安装口播模型。画面仍会检查，缺失的口播证据需要人工复核。
        </p>
      )}
      <p className="hint inline">
        <ShieldCheck size={15} />
        仅处理有权使用的素材。视频保存在当前自托管服务器。
      </p>
      <ErrorLine text={error} />
      <div className="actions">
        <button className="btn" onClick={() => (working ? ctrl.current?.abort() : close())}>
          {working ? '停止上传' : '稍后上传'}
        </button>
        <button className="btn primary" disabled={!file || working} onClick={send}>
          {working ? (
            <Spin />
          ) : (
            <>
              <Check size={16} />
              开始检查
            </>
          )}
        </button>
      </div>
    </Modal>
  )
}

export function Queue({
  v,
  back,
  writer,
  refresh,
  openUpload,
}: {
  v: Version
  back: () => void
  writer: boolean
  refresh: () => Promise<void>
  openUpload: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const stopped = ['failed', 'canceled'].includes(v.state)
  const [worker, setWorker] = useState(true)
  useEffect(() => {
    if (v.state === 'queued')
      void call<{ worker: boolean }>('/health')
        .then((x) => setWorker(x.worker))
        .catch(() => {})
  }, [v.state])
  const change = async () => {
    setBusy(true)
    setError('')
    try {
      await call('/versions/' + v.id + (stopped ? '/retry' : '/cancel'), {})
      await refresh()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="content narrow">
      <div className="sheet queue">
        <div className="iconBubble">{stopped ? <RefreshCw /> : <FilePlus2 />}</div>
        <p className="overline">
          V{v.n} · {v.filename}
        </p>
        <h2>{v.stage}</h2>
        {!stopped && (
          <>
            <progress max={100} value={v.progress} />
            <p>{v.progress}% · 可以返回项目列表，任务将在服务端继续。</p>
          </>
        )}
        {!worker && v.state === 'queued' && (
          <p className="warn">暂无在线处理进程。请检查工作区运行状态，任务保留在队列中。</p>
        )}
        <ErrorLine text={error || v.error} />
        <div className="actions">
          <button className="btn" onClick={back}>
            返回项目
          </button>
          {writer && (
            <>
              <button className="btn" disabled={busy} onClick={change}>
                {stopped ? '重试' : '取消任务'}
              </button>
              {stopped && (
                <button className="btn primary" onClick={openUpload}>
                  提交新版
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  )
}
