export type Channel = 'screen' | 'speech' | 'file' | 'human' | 'both' | 'either'
export type Rule = {
  kind: 'require' | 'avoid' | 'price' | 'ratio' | 'duration' | 'black' | 'silence' | 'manual'
  target: string
  channel: Channel
  window: 'first' | 'last' | 'all'
  seconds: number
  quote: string
  severity: 'blocking' | 'note'
  label?: string
}
export type Contract = { name: string; brief: string; rules: Rule[] }
export type Evidence = {
  source: 'screen' | 'speech' | 'file'
  start: number
  end: number
  text: string
  score: number | null
  box: number[] | null
  frame: string | null
  method: string
}
export type Finding = {
  rule_id: string
  status: 'uncertain' | 'conflict' | 'manual' | 'matched' | 'clear'
  reason: string
  action: string
  evidence: string[]
  detail: { context_only?: string[]; values?: Record<string, string>; missing?: string[] }
}
export type Trace = {
  tool: string
  note: string
  ms: number
  observed: Record<string, unknown> & { requests?: { t: number; why: string }[] }
}
export type Comparison = Record<
  'resolved' | 'regressed' | 'unchanged' | 'added' | 'removed' | 'changed',
  string[]
>
export type Report = {
  meta: {
    width: number
    height: number
    bytes: number
    duration: number
    audio: boolean
    codec: string
    proxy_frames?: number
  }
  contract: Contract
  rules: Record<string, Rule>
  findings: Finding[]
  evidence: Record<string, Evidence>
  trace: Trace[]
  warnings: string[]
  wave: number[]
  coverage: {
    scan_hz?: number
    used: number[]
    screen: boolean
    speech: boolean
    budget: number
    largest_gap: number
    reused: number
  }
  comparison: Comparison | null
  elapsed_ms: number
  profile: string
  evidence_digest: string
  source_sha256: string
}
export type Vote = {
  resolution: 'confirmed' | 'fix' | 'waived' | 'reset'
  note: string
  actor: string
  at: number
}
export type FrameLine = { text: string; score: number; box: number[] }
export type Supplement = {
  id: string
  vid: string
  rule_id: string
  frame: number
  time: number
  note: string
  actor: string
  at: number
  lines: FrameLine[]
  was_sampled: boolean
  in_window: boolean
  superseded?: Vote | null
  digest?: string
}
export type Verdict = 'approved' | 'returned'
export type Version = {
  id: string
  n: number
  pid: string
  state: 'queued' | 'running' | 'failed' | 'done' | 'canceled'
  progress: number
  stage: string
  author: string
  size: number
  error: string
  created?: number
  updated?: number
  filename: string
  sha256: string
  revision: number
  status: 'open' | Verdict
  review_note?: string
  reviewer?: string
  parent?: string
  report?: Report
  decisions?: Record<string, Vote>
  supplements?: Supplement[]
}
export type Reviewed = Version & { report: Report; decisions: Record<string, Vote> }
export type Project = { id: string; name: string; contract: Contract; created?: number; versions: Version[] }
export type Role = 'owner' | 'editor' | 'reviewer' | 'viewer'
export type Member = { id: string; username: string; role: Role }
export type User = {
  username: string
  role: Role
  workspace: string
  spaces: { id: string; name: string; role: Role }[]
  csrf: string
}
export type Boot = {
  needs_setup: boolean
  requires_code: boolean
  asr: boolean
  llm: boolean
  four_eyes: boolean
}
export type Stats = {
  counts: Record<string, number>
  quota: number
  used: number
  worker_count: number
  p95_ms: number | null
}
export type Audit = {
  check: { valid: boolean; checked: number; head?: string; broken_at?: number }
  events: {
    seq: number
    at: number
    action: string
    actor: string
    item: string
    detail: Record<string, unknown>
    hash: string
  }[]
}
export type Jump = { time: number; eid?: string; playTo?: number }
