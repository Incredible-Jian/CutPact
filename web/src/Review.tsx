import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  CircleCheck,
  ClipboardCheck,
  Download,
  FileText,
  GitCompareArrows,
  ListChecks,
  Plus,
  ScanSearch,
  Search,
  Workflow,
} from 'lucide-react'
import { clsx } from 'clsx'
import type { Finding, Jump, Project, Reviewed, User, Verdict, Vote } from './types'
import { bytes, call, minutes, order, reviewNames, risk } from './service'
import { Player } from './Player'
import { Checklist, Comparison, Process, SearchEvidence } from './Inspect'
import { CloseDialog, Closed, DecisionDialog, ExportDialog } from './Decisions'
import { Modal } from './ui'
import { Reinspect, sampleLines, inWindow, frameEligible } from './Reinspect'
import type { FrameDraft } from './Reinspect'

type ReviewProps = {
  user: User | null
  fourEyes: boolean
  project: Project
  cut: Reviewed
  go: (vid: string) => void
  refresh: () => Promise<void>
  update: (v: Reviewed) => void
  exit: () => void
  upload: () => void
  notify: (s: string) => void
}
export function Review({
  user,
  fourEyes,
  project,
  cut,
  go,
  refresh,
  update,
  exit,
  upload,
  notify,
}: ReviewProps) {
  const demo = project.id === 'showcase'
  const r = cut.report
  const top = r.findings.slice().sort((a, b) => order(a) - order(b))[0]
  const first = top.evidence[0] || r.findings.find((f) => f.evidence.length)?.evidence[0]
  const [selected, setSelected] = useState(top.rule_id)
  const [jump, locate] = useState<Jump>({ eid: first, time: first ? r.evidence[first].start : 0 })
  const [tab, setTab] = useState<'list' | 'diff' | 'process'>('list')
  const [filter, setFilter] = useState<'all' | 'risk' | 'pending'>('all')
  const [modal, setModal] = useState<'' | 'search' | 'export' | 'vote' | 'close' | 'versions' | 'frame'>('')
  const [target, setTarget] = useState<Finding>(top)
  const [anchor, setAnchor] = useState<number | undefined>()
  const [previous, setPrevious] = useState<Reviewed | undefined>()
  const [reopen, setReopen] = useState(0)
  const [frame, setFrame] = useState(0)
  const editable = demo || user?.role === 'owner' || user?.role === 'reviewer'
  const writer = !demo && (user?.role === 'owner' || user?.role === 'editor')
  const blocked = !!(!demo && fourEyes && cut.author === user?.username)
  const approved = cut.status !== 'open'
  const versions = project.versions.slice().sort((a, b) => a.n - b.n)
  const current = versions.findIndex((v) => v.id === cut.id)
  const done = Object.keys(cut.decisions).length
  const risks = r.findings.filter(
    (f) => risk(f) || (!cut.decisions[f.rule_id] && cut.supplements?.some((x) => x.rule_id === f.rule_id)),
  ).length
  const pending = r.findings.length - done
  useEffect(() => {
    const ref = demo
      ? project.versions.find((v) => v.n === cut.n - 1)
      : project.versions.find((v) => v.id === cut.parent)
    if (!ref) return
    if (demo) {
      setPrevious(ref as Reviewed)
      return
    }
    const controller = new AbortController()
    void call<Reviewed>('/versions/' + ref.id, undefined, 'GET', controller.signal)
      .then(setPrevious)
      .catch(() => {})
    return () => controller.abort()
  }, [cut.id, cut.n, cut.parent, demo, project.versions])
  const pick = (id: string, auto = false) => {
    const f = r.findings.find((x) => x.rule_id === id)
    if (!f) return
    setTab('list')
    setSelected(id)
    if (auto) {
      setFilter('all')
      setReopen((i) => i + 1)
    }
    const eid = f.evidence[0]
    if (eid) locate({ eid, time: r.evidence[eid].start })
    else if (r.rules[id].window === 'last') locate({ time: Math.max(0, r.meta.duration - r.rules[id].seconds) })
    else if (r.rules[id].window === 'first') locate({ time: 0 })
    else locate({ time: jump.time })
    if (auto)
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>('[data-rule="' + id + '"]')
        if (el && el.parentElement) {
          const parent = el.parentElement
          parent.scrollTop += el.getBoundingClientRect().top - parent.getBoundingClientRect().top
        }
      })
  }
  async function vote(resolution: Vote['resolution'], note: string) {
    const revision = cut.revision
    if (demo) {
      const decisions = { ...cut.decisions }
      if (resolution === 'reset') delete decisions[target.rule_id]
      else
        decisions[target.rule_id] = { resolution, note, actor: '访客模拟', at: Math.floor(Date.now() / 1000) }
      update({ ...cut, decisions, revision: revision + 1 })
    } else {
      await call('/versions/' + cut.id + '/decisions/' + target.rule_id, { resolution, note, revision })
      await refresh()
    }
    notify(demo ? '已保存模拟结论，刷新后重置' : '复核结论已保存')
    if (filter === 'pending') {
      const next = r.findings.find((f) => f.rule_id !== target.rule_id && !cut.decisions[f.rule_id])
      if (next) pick(next.rule_id)
    }
  }
  async function supplement(data: FrameDraft) {
    if (demo) {
      const lines = await sampleLines(cut.id, data.frame)
      const group = cut.supplements || []
      const old = cut.decisions[data.rule_id]
      const superseded = old && old.resolution !== 'fix' ? old : null
      const decisions = { ...cut.decisions }
      if (superseded) delete decisions[data.rule_id]
      const extra = {
        id: 'simulation-' + cut.id + '-' + (group.length + 1),
        vid: cut.id,
        rule_id: data.rule_id,
        frame: data.frame,
        actor: '访客模拟',
        at: Math.floor(Date.now() / 1000),
        time: Math.round((data.frame / 24) * 1000) / 1000,
        lines,
        was_sampled: r.coverage.used.some((t) => Math.round(t * 24) === data.frame),
        note: data.note,
        in_window: inWindow(r.rules[data.rule_id], r.meta.duration, data.frame),
        superseded,
      }
      update({ ...cut, decisions, revision: cut.revision + 1, supplements: [...group, extra] })
    } else {
      await call('/versions/' + cut.id + '/supplements', data)
      await refresh()
    }
    pick(data.rule_id, true)
    locate({ time: (data.frame + 0.18) / 24 })
    notify(demo ? '已加入模拟补查，初检结果保持不变' : '补查已附到要求，请核对新增证据')
  }
  async function close(result: Verdict, note: string) {
    if (demo)
      update({ ...cut, status: result, revision: cut.revision + 1, review_note: note, reviewer: '访客模拟' })
    else {
      await call('/versions/' + cut.id + '/close', { result, note, revision: cut.revision })
      await refresh()
    }
    notify(result === 'approved' ? '已记录批准意见' : '已记录退回意见')
  }
  const showSearch = (t?: number) => {
    setAnchor(t)
    setModal('search')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === '/' && !modal && !(e.target as HTMLElement)?.closest('input,textarea,select')) {
        e.preventDefault()
        showSearch()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal])
  const onClose = () => setModal('')
  return (
    <main className="review content">
      <header className="reviewTop">
        <div className="titleGroup">
          {!demo && (
            <button aria-label="返回项目" onClick={exit} className="btn square">
              <ArrowLeft size={17} />
            </button>
          )}
          <div className="titleCopy">
            <div className="titleLine">
              <h1 title={project.name}>{project.name}</h1>
              <span className={clsx('pill', cut.status)}>
                <i />
                {approved ? reviewNames[cut.status] : risks ? risks + ' 项需关注' : '待人工复核'}
              </span>
            </div>
            <div className="fileLine">
              <FileText size={13} />
              <b>{cut.filename}</b>
              <i />
              {minutes(r.meta.duration, false)}
              <i />
              {bytes(cut.size)}
              <i />
              {r.meta.codec.toUpperCase()}
            </div>
          </div>
        </div>
        <div className="reviewTools">
          <div className="versionSwitch" aria-label="审片版本">
            {versions.length <= 4 ? (
              versions.map((v) => (
                <button key={v.id} aria-pressed={v.id === cut.id} onClick={() => v.id !== cut.id && go(v.id)}>
                  V{v.n}
                </button>
              ))
            ) : (
              <button aria-pressed="true" onClick={() => setModal('versions')}>
                版本 V{cut.n}
                <ChevronDown size={13} />
              </button>
            )}
            {writer && (
              <button onClick={upload} aria-label="上传新版本" title="沿用本商单上传改版">
                <Plus size={16} />
              </button>
            )}
          </div>
          <button className="btn" onClick={() => showSearch()} title="搜索证据  /">
            <Search size={16} />
            查证
          </button>
          <button className="btn primary" onClick={() => setModal('export')}>
            <Download size={16} />
            导出报告
          </button>
        </div>
      </header>
      <div className="reviewGrid">
        <Player
          cut={cut}
          jump={jump}
          onPick={(key) => pick(key, true)}
          onFocus={showSearch}
          onInspect={
            editable && !approved && Object.values(r.rules).some(frameEligible)
              ? (n) => {
                  setFrame(n)
                  setModal('frame')
                }
              : undefined
          }
        />
        <section className="inspector">
          <div className="tabs" role="group" aria-label="审阅视图">
            {(
              [
                ['list', '验收清单', ListChecks],
                ['diff', '版本对比', GitCompareArrows],
                ['process', '取证过程', Workflow],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                aria-pressed={tab === k}
                className={clsx({ on: tab === k })}
                onClick={() => setTab(k)}
              >
                <Icon size={17} />
                {label}
                {k === 'diff' && r.comparison && r.comparison.regressed.length > 0 && <i />}
              </button>
            ))}
          </div>
          {tab === 'list' ? (
            <Checklist
              key={reopen}
              cut={cut}
              selected={selected}
              jump={jump}
              pick={pick}
              locate={locate}
              canReview={editable && !approved}
              vote={(f) => {
                setTarget(f)
                setModal('vote')
              }}
              filter={filter}
              setFilter={setFilter}
            />
          ) : tab === 'diff' ? (
            <Comparison cut={cut} previous={previous} pick={pick} go={go} />
          ) : (
            <Process r={r} locate={locate} />
          )}
          {approved ? (
            <Closed
              cut={cut}
              reset={() =>
                update({
                  ...cut,
                  decisions: {},
                  supplements: [],
                  revision: 0,
                  status: 'open',
                  reviewer: '',
                  review_note: '',
                })
              }
            />
          ) : (
            <div className="panelFoot spread">
              <div className="readout">
                <div>
                  人工复核 <strong>{done}</strong>
                  <span> / {r.findings.length}</span>
                  {demo && <em>模拟</em>}
                </div>
                <div className="segments" role="img" aria-label={pending + ' 项未复核'}>
                  {r.findings.map((f) => (
                    <i key={f.rule_id} className={cut.decisions[f.rule_id]?.resolution || ''} />
                  ))}
                </div>
              </div>
              {editable ? (
                <button className="btn primary" onClick={() => setModal('close')}>
                  <ClipboardCheck size={16} />
                  提交审阅
                </button>
              ) : (
                <span className="muted">由审核人提交</span>
              )}
            </div>
          )}
        </section>
      </div>
      <div className="reviewFoot spread">
        {demo ? (
          <span className="inline">
            <ScanSearch size={16} /> AI 合成样片 · 真实离线识别结果，复核操作仅在本页模拟
          </span>
        ) : (
          <span className="inline">
            <CircleCheck size={16} /> 分析完成 · {r.coverage.used.length} 帧 OCR · 抽帧存在间隔，请核对原片
          </span>
        )}
        {demo && versions[current + 1] ? (
          <button className="nextVersion" onClick={() => go(versions[current + 1].id)}>
            {cut.n === 1 ? '查看 V2 修改结果' : '查看 V3 最终版'} <ArrowRight size={15} />
          </button>
        ) : (
          <span className="mono footHash">SHA-256　{cut.sha256.slice(0, 12)}…</span>
        )}
      </div>
      {modal === 'search' && <SearchEvidence cut={cut} at={anchor} locate={locate} onClose={onClose} />}
      {modal === 'frame' && (
        <Reinspect cut={cut} initial={frame} selected={selected} save={supplement} close={onClose} />
      )}
      {modal === 'vote' && (
        <DecisionDialog cut={cut} f={target} onClose={onClose} save={vote} blocked={blocked} />
      )}
      {modal === 'close' && <CloseDialog cut={cut} onClose={onClose} save={close} blocked={blocked} />}
      {modal === 'export' && <ExportDialog cut={cut} onClose={onClose} />}
      {modal === 'versions' && (
        <Modal title="全部版本" onClose={onClose}>
          <div className="rows">
            {versions.map((v) => (
              <button
                className="rowText"
                key={v.id}
                onClick={() => {
                  onClose()
                  go(v.id)
                }}
              >
                <b>V{v.n}</b>
                <div>
                  {v.filename}
                  <p>{v.stage}</p>
                </div>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </main>
  )
}
