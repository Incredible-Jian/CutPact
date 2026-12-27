import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  ChevronRight,
  Clock3,
  Crosshair,
  Eye,
  FileCheck2,
  Info,
  ListFilter,
  Mic2,
  Monitor,
  Search,
  ShieldCheck,
  StepForward,
} from 'lucide-react'
import type { Evidence, Finding, Jump, Report, Reviewed } from './types'
import { fileUrl, minutes, order, risk, sources, status, titleOf, voteNames } from './service'
import { Empty, Indicator, Modal } from './ui'
import { ExtraCards } from './Reinspect'

export type InspectorProps = {
  cut: Reviewed
  selected: string
  jump: Jump
  pick: (id: string, auto?: boolean) => void
  locate: (j: Jump) => void
  canReview: boolean
  vote: (f: Finding) => void
  filter: 'all' | 'risk' | 'pending'
  setFilter: (v: 'all' | 'risk' | 'pending') => void
}
export function Checklist({
  cut,
  selected,
  jump,
  pick,
  locate,
  canReview,
  vote,
  filter,
  setFilter,
}: InspectorProps) {
  const r = cut.report
  const [expanded, setExpanded] = useState(true)
  const [openBrief, setBrief] = useState(false)
  const hits = r.findings.filter(
    (f) => risk(f) || (!cut.decisions[f.rule_id] && cut.supplements?.some((x) => x.rule_id === f.rule_id)),
  )
  const pending = r.findings.filter((f) => !cut.decisions[f.rule_id])
  const shown = (filter === 'risk' ? hits : filter === 'pending' ? pending : r.findings)
    .slice()
    .sort((a, b) => order(a) - order(b))
  return (
    <>
      <div className="listTools spread">
        <div className="filters" aria-label="过滤要求">
          {(
            [
              ['all', '全部', r.findings.length],
              ['risk', '需关注', hits.length],
              ['pending', '未复核', pending.length],
            ] as const
          ).map(([k, v, n]) => (
            <button
              key={k}
              className={clsx({ on: filter === k })}
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
            >
              {v}
              <b>{n}</b>
            </button>
          ))}
        </div>
        <button className="quiet" onClick={() => setBrief(true)}>
          <BookOpenText size={15} />
          商单原文
        </button>
      </div>
      <div className="checkScroll">
        {r.warnings.map((w, i) => (
          <p key={i} className="warn">
            <Info size={15} />
            {w}
          </p>
        ))}
        {shown.length === 0 && (
          <Empty>
            <h3>{filter === 'risk' ? '本次检查没有标出异常' : '当前没有未复核项'}</h3>
            <p>抽帧存在间隔，最终放行仍需人工决定。</p>
            <button className="btn" onClick={() => setFilter('all')}>
              查看全部要求
            </button>
          </Empty>
        )}
        {shown.map((f) => {
          const id = f.rule_id
          const rule = r.rules[id],
            decision = cut.decisions[id]
          const active = selected === id && expanded
          const extra = (cut.supplements || []).filter((x) => x.rule_id === id)
          return (
            <article key={id} data-rule={id} className={clsx('finding', f.status, { active })}>
              <button
                className="findingTop"
                aria-expanded={active}
                onClick={() => {
                  if (active) {
                    setExpanded(false)
                  } else {
                    setExpanded(true)
                    pick(id)
                  }
                }}
              >
                <Indicator value={f.status} compact />
                <b>{titleOf(f, rule)}</b>
                {decision ? (
                  <small className={clsx('pill', decision.resolution)}>{voteNames[decision.resolution]}</small>
                ) : (
                  <small>{extra.length ? '补查待核' : status[f.status]}</small>
                )}
                <ChevronRight size={14} className={clsx('chev', { open: active })} />
              </button>
              {active && (
                <div className="findingBody">
                  <p className="findingReason">
                    {f.reason}
                    {rule.severity === 'note' ? ' · 提醒项' : ''}
                  </p>
                  <EvidenceRows cut={cut} f={f} jump={jump} locate={locate} />
                  <ExtraCards cut={cut} items={extra} go={(time) => locate({ time })} />
                  {f.action && risk(f) && <p className="actionTip">{f.action}</p>}
                  {decision && (
                    <p className="decisionNote">
                      {decision.actor} · {voteNames[decision.resolution]}
                      {decision.note ? ' · ' + decision.note : ''}
                    </p>
                  )}
                  <div className="spread cardEnd">
                    <button className="quiet" onClick={() => setBrief(true)}>
                      第 {r.findings.indexOf(f) + 1} 条要求 <ArrowUpRight size={13} />
                    </button>
                    {canReview && (
                      <button className="smallBtn" onClick={() => vote(f)}>
                        {decision ? '更改结论' : '填写复核'}
                        <ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </article>
          )
        })}
      </div>
      {openBrief && (
        <Modal
          title="商单与验收要求"
          hint="原文与确认后的条款分开保留。核对每一条的来源及检查范围。"
          onClose={() => setBrief(false)}
        >
          {r.contract.brief && <pre className="briefText">{r.contract.brief}</pre>}
          <div className="rows">
            {r.findings.map((f, i) => {
              const rule = r.rules[f.rule_id]
              return (
                <button
                  className="rowText"
                  key={f.rule_id}
                  onClick={() => {
                    setBrief(false)
                    setExpanded(true)
                    setFilter('all')
                    pick(f.rule_id, true)
                  }}
                >
                  <span className="roundnum">{i + 1}</span>
                  <div>
                    <strong>{rule.label}</strong>
                    <p>
                      {rule.quote || '手动添加'} · {rule.severity === 'blocking' ? '批准前必核' : '提醒项'}
                    </p>
                  </div>
                  <ChevronRight size={16} />
                </button>
              )
            })}
          </div>
        </Modal>
      )}
    </>
  )
}

function EvidenceRows({
  cut,
  f,
  jump,
  locate,
}: {
  cut: Reviewed
  f: Finding
  jump: Jump
  locate: (j: Jump) => void
}) {
  const r = cut.report,
    rule = r.rules[f.rule_id]
  const [all, setAll] = useState(false)
  const refs = f.evidence.filter((id) => r.evidence[id])
  const primary = refs.filter(
    (k, i) => refs.findIndex((x) => r.evidence[x].source === r.evidence[k].source) === i,
  )
  const ids = all ? refs : primary
  if (!refs.length) return null
  const isPrice = rule.kind === 'price'
  return (
    <div className={clsx('evidenceRows', { price: isPrice && primary.length > 1 && !all })}>
      {ids.map((id) => {
        const e = r.evidence[id],
          speech = e.source === 'speech',
          amount = f.detail.values?.[id]
        const contrary =
          isPrice && amount !== undefined && Number(amount) !== Number(rule.target) && f.status === 'conflict'
        return (
          <button
            className={clsx('eItem', { selected: jump.eid === id, contrary })}
            key={id}
            onClick={() => locate({ eid: id, time: e.start, playTo: speech ? e.end + 0.1 : undefined })}
            title={e.text}
          >
            <span className="spread">
              <span className="inline">
                {speech ? <Mic2 size={14} /> : <Monitor size={14} />}
                {sources[e.source]}
                {f.detail.context_only?.includes(id) ? ' · 仅供定位' : ''}
              </span>
              <span className="snapAt">
                {minutes(e.start)}
                <StepForward size={12} />
              </span>
            </span>
            {amount ? (
              <strong>
                {amount}
                <em> 元</em>
              </strong>
            ) : (
              <strong className="textEvidence">{e.text}</strong>
            )}
            <small>
              {speech
                ? '回听转写原声'
                : e.score == null
                  ? '定位片段'
                  : 'OCR ' + (e.score * 100).toFixed(2) + '%'}
            </small>
          </button>
        )
      })}
      {refs.length > primary.length && (
        <button className="extra quiet" onClick={() => setAll(!all)}>
          {all ? '收起重复证据' : '再看 ' + (refs.length - primary.length) + ' 处证据'}
        </button>
      )}
    </div>
  )
}
export function Comparison({
  cut,
  previous,
  pick,
  go,
}: {
  cut: Reviewed
  previous?: Reviewed
  pick: (id: string, auto?: boolean) => void
  go: (id: string) => void
}) {
  const r = cut.report,
    d = r.comparison
  if (!d)
    return (
      <Empty>
        <FileCheck2 size={30} />
        <h3>这是第一个完成检查的版本</h3>
        <p>切换到后续版本，就能看到哪些要求已经满足，哪些要求还需要复查。</p>
      </Empty>
    )
  const groups = [
    ['regressed', '新增问题', 'bad'],
    ['resolved', '已改善', 'good'],
    ['changed', '状态变化', 'bad'],
    ['added', '新增要求', ''],
    ['removed', '移除要求', ''],
    ['unchanged', '状态不变', ''],
  ] as const
  return (
    <div className="innerScroll">
      <div className="diffHead">
        <p className="overline">
          V{previous?.n ?? cut.n - 1} <ArrowRight size={14} /> V{cut.n} · 机器初检对比
        </p>
        <h3>
          改善 {d.resolved.length} 项，新增问题 {d.regressed.length} 项
        </h3>
        <p>只比较同一要求的初检结果，人工决定留在各自版本。</p>
      </div>
      <div className="groups">
        {groups.map(([k, label, tone]) =>
          d[k].length ? (
            <section key={k}>
              <h4 className={tone}>
                {label} <span>{d[k].length}</span>
              </h4>
              {d[k].map((id) => {
                const old = previous?.report.findings.find((x) => x.rule_id === id)
                const now = r.findings.find((x) => x.rule_id === id)
                const show = now || old
                if (!show) return null
                return (
                  <button
                    key={id}
                    className="rowText"
                    onClick={() => (now ? pick(id, true) : previous && go(previous.id))}
                  >
                    <Indicator value={show.status} compact />
                    <div>
                      <strong>{(r.rules[id] || previous?.report.rules[id])?.label}</strong>
                      <p>
                        {old ? status[old.status] : '—'} → {now ? status[now.status] : '—'}
                      </p>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                )
              })}
            </section>
          ) : null,
        )}
      </div>
      {previous && (
        <button className="btn fullWidth" onClick={() => go(previous.id)}>
          回看 V{previous.n} 的原始证据
        </button>
      )}
    </div>
  )
}

export function Process({ r, locate }: { r: Report; locate: (j: Jump) => void }) {
  return (
    <div className="innerScroll">
      <div className="traceIntro">
        <h3>这次检查是怎么做的</h3>
        <p>
          以 {r.coverage.scan_hz || 8} Hz
          扫描低清代理画面，再按短时变化、口播和指定时段选帧。首轮核对后，用剩余预算补查。
        </p>
      </div>
      <div className="metrics">
        {[
          [r.coverage.used.length + ' / ' + r.coverage.budget, '已用 OCR 次数'],
          [r.coverage.largest_gap + ' s', '最大采样间隔'],
          [(r.elapsed_ms / 1000).toFixed(1) + ' s', '分析用时'],
        ].map(([v, k]) => (
          <div key={k}>
            <b>{v}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>
      <div className="trace">
        {r.trace.map((s, i) => (
          <details key={i} open={s.tool === 'replan'}>
            <summary>
              <span className="roundnum">{i + 1}</span>
              <b>{s.note}</b>
              <time>{(s.ms / 1000).toFixed(1)}s</time>
              <ChevronRight size={14} />
            </summary>
            {s.observed.requests ? (
              <div className="tasks">
                {s.observed.requests.map((task) => (
                  <button key={task.t} onClick={() => locate({ time: task.t })}>
                    <time>{minutes(task.t)}</time>
                    <span>{task.why}</span>
                    <Crosshair size={14} />
                  </button>
                ))}
              </div>
            ) : (
              <dl className="traceMeta">
                {Object.entries(s.observed).map(([k, v]) => (
                  <div key={k}>
                    <dt>
                      {(
                        {
                          ticks: '扫描位置',
                          hz: '每秒取样',
                          black: '黑场段数',
                          segments: '转写片段',
                          model: '语音模型',
                          read: '本轮帧数',
                          total: '累计帧数',
                          snippets: '文字片段',
                          conflicts: '冲突',
                          uncertain: '证据不足',
                        } as Record<string, string>
                      )[k] || k}
                    </dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </details>
        ))}
      </div>
      <p className="hint">
        <Info size={14} /> 耗时为分析节点的累计墙钟时间，不含上传和转码。未命中不代表全片都没有。复用缓存{' '}
        {r.coverage.reused} 次。
      </p>
      <p className="mono hash">
        SHA-256 · 证据摘要
        <br />
        {r.evidence_digest}
      </p>
    </div>
  )
}
const iconMap = { screen: Eye, speech: Mic2, file: Clock3 }
export function SearchEvidence({
  cut,
  at,
  onClose,
  locate,
}: {
  cut: Reviewed
  at?: number
  onClose: () => void
  locate: (j: Jump) => void
}) {
  const [q, setQ] = useState('')
  const [ch, setCh] = useState<Evidence['source'] | 'all'>('all')
  const rows = useMemo(
    () =>
      Object.entries(cut.report.evidence)
        .filter(
          ([id, e]) =>
            (ch === 'all' || e.source === ch) &&
            (e.text.toLowerCase().includes(q.trim().toLowerCase()) ||
              minutes(e.start).includes(q.trim()) ||
              cut.report.findings.some((f) => f.detail.values?.[id] === q.trim())),
        )
        .sort(([, a], [, b]) =>
          at != null ? Math.abs(a.start - at) - Math.abs(b.start - at) : a.start - b.start,
        ),
    [cut, ch, q, at],
  )
  const [limit, setLimit] = useState(60)
  return (
    <Modal
      title={at === undefined ? '检索全片证据' : '靠近 ' + minutes(at) + ' 的证据'}
      onClose={onClose}
      hint="按识别原文、数字或时间码检索。语音是自动转写，时间为近似值。"
    >
      <div className="search">
        <Search size={17} />
        <input
          autoFocus
          placeholder="搜索文字、金额或 00:05"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="搜索证据"
        />
      </div>
      <div className="spread filterLine">
        <div className="filters">
          {(['all', 'screen', 'speech', 'file'] as const).map((k) => (
            <button key={k} className={ch === k ? 'on' : ''} onClick={() => setCh(k)}>
              {k === 'all' ? '全部' : sources[k]}
            </button>
          ))}
        </div>
        <small className="inline">
          <ListFilter size={14} />
          {rows.length} 条
        </small>
      </div>
      {!rows.length && <Empty>没有找到相关的识别结果。可换个关键词，或直接播放视频。</Empty>}
      <div className="searchResults">
        {rows.slice(0, limit).map(([id, e]) => {
          const Icon = iconMap[e.source]
          return (
            <button
              className="rowText"
              key={id}
              onClick={() => {
                locate({ eid: id, time: e.start, playTo: e.source === 'speech' ? e.end : undefined })
                onClose()
              }}
            >
              {e.frame ? <img loading="lazy" src={fileUrl(cut, e.frame)} alt="" /> : <Icon size={17} />}
              <div>
                <strong>{e.text}</strong>
                <p>
                  {sources[e.source]} · {e.method}{' '}
                  {typeof e.score === 'number' ? ' · ' + (100 * e.score).toFixed(2) + '%' : ''}
                </p>
              </div>
              <time>{minutes(e.start)}</time>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
      {rows.length > limit && (
        <button className="btn fullWidth" onClick={() => setLimit(limit + 60)}>
          继续加载
        </button>
      )}
      <p className="hint inline">
        <ShieldCheck size={14} />
        识别分数只针对文字读取，不代表满足商单的概率。
      </p>
    </Modal>
  )
}
