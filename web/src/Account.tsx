import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleDot,
  Copy,
  Database,
  ExternalLink,
  FileVideo2,
  FolderPlus,
  GitBranch,
  HelpCircle,
  KeyRound,
  Laptop,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { clsx } from 'clsx'
import type { Audit, Boot, Member, Project, Stats, User, Version } from './types'
import { bytes, call, date, message, ongoing, repo, reviewNames, roles } from './service'
import { Empty, ErrorLine, Modal, Spin } from './ui'
export function Login({
  boot,
  close,
  success,
}: {
  boot: Boot
  close: () => void
  success: () => Promise<void>
}) {
  const [busy, working] = useState(false)
  const [error, setError] = useState('')
  const init = boot.needs_setup
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    working(true)
    setError('')
    try {
      await call(init ? '/setup' : '/login', data)
      await success()
    } catch (err) {
      setError(message(err))
    } finally {
      working(false)
    }
  }
  return (
    <Modal
      title={init ? '创建本机工作区' : '登录工作区'}
      hint={init ? '首次使用，请设置管理员账号。凭据保存在当前服务器。' : '使用团队管理员分配的账号。'}
      onClose={close}
      locked={busy}
    >
      <form onSubmit={submit}>
        {init && (
          <label className="field">
            工作区名称
            <input required name="workspace" placeholder="品牌内容工作室" maxLength={60} />
          </label>
        )}
        <Username />
        <Password label={init ? '管理员密码' : '密码'} current={!init} />
        {init && boot.requires_code && (
          <label className="field">
            初始化口令
            <input type="password" required name="setup_code" autoComplete="off" maxLength={128} />
          </label>
        )}
        <ErrorLine text={error} />
        <div className="actions">
          <button className="btn primary fullWidth" disabled={busy}>
            {busy ? <Spin /> : init ? '创建工作区' : '登录'}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </Modal>
  )
}
function Username() {
  return (
    <label className="field">
      用户名
      <input
        minLength={3}
        maxLength={48}
        pattern="[a-zA-Z0-9_@.\-]{3,48}"
        placeholder="至少 3 位，使用英文、数字或 _ @ . -"
        required
        name="username"
        autoComplete="username"
      />
    </label>
  )
}
function Password({
  label,
  current = false,
  name = 'password',
}: {
  label: string
  current?: boolean
  name?: string
}) {
  return (
    <label className="field">
      {label}
      <input
        type="password"
        required
        minLength={12}
        maxLength={128}
        name={name}
        autoComplete={current ? 'current-password' : 'new-password'}
        placeholder="至少 12 个字符"
      />
    </label>
  )
}
export function Install({ close }: { close: () => void }) {
  return (
    <Modal title="在自己的电脑审片" onClose={close}>
      <div className="summaryBox">
        <Laptop size={23} />
        <h3>视频留在你的工作区</h3>
        <p>
          {import.meta.env.MODE === 'showcase'
            ? '想检查自己的短片，可以返回本机快检。团队工作台另提供项目归档、角色权限和双人复核。'
            : '交互样片只含虚构素材。团队工作台支持真实项目、角色权限、双人复核与离线报告。'}
        </p>
      </div>
      <div className="rows">
        <a className="rowText" href={repo + '/releases/latest'} target="_blank" rel="noreferrer">
          <Database size={18} />
          <div>
            <strong>下载发布包</strong>
            <p>包含预构建界面与三版练习视频</p>
          </div>
          <ExternalLink size={16} />
        </a>
        <a className="rowText" href={repo + '#quickstart'} target="_blank" rel="noreferrer">
          <GitBranch size={18} />
          <div>
            <strong>查看启动指南</strong>
            <p>Windows 或 Docker · 口播模型单独下载</p>
          </div>
          <ExternalLink size={16} />
        </a>
      </div>
      <p className="hint">默认使用本地 OCR 和可选的离线语音识别。语言模型辅助解析需要另行配置。</p>
    </Modal>
  )
}
export function Guide({ close }: { close: () => void }) {
  return (
    <Modal title="四步看懂帧契" onClose={close}>
      <div className="steps">
        {[
          [
            '先听价格，再看画面',
            '点 V1 价格卡里的口播，回听“到手价三十九元”。再点画面证据，核对 05.25 秒的 59 元。',
          ],
          [
            '对暂停画面追加证据',
            '按方向键细调画面，再点「补查这一帧」。选择对应商单要求并说明原因。补查会单独保留，已有通过或豁免结论须重审。',
          ],
          ['看看改稿引入了什么问题', '切到 V2，打开版本对比。两处问题已改善，但片尾文案换成了“探索更多”。'],
          [
            '看完证据，再做决定',
            'V3 补回“立即选购”。系统不会自动批准。可以填写每条复核结论，也可带着修改意见退回。',
          ],
        ].map(([a, b], i) => (
          <div className="rowText" key={i}>
            <span className="roundnum">{i + 1}</span>
            <div>
              <strong>{a}</strong>
              <p>{b}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="hint">键盘快捷键　空格播放或暂停，← / → 逐帧，Shift 加方向键跳一秒，/ 打开证据检索。</p>
      <div className="actions">
        <button className="btn primary" onClick={close}>
          开始查看 <ArrowRight size={15} />
        </button>
      </div>
    </Modal>
  )
}

type LibraryProps = {
  projects: Project[]
  user: User
  boot: Boot
  open: (p: Project, v: Version) => void
  upload: (p: Project) => void
  newProject: (p?: Project) => void
  reload: () => Promise<void>
  demo: () => void
  notify: (s: string) => void
}
export function Library({
  projects,
  user,
  boot,
  open,
  upload,
  newProject,
  reload,
  demo,
  notify,
}: LibraryProps) {
  const [q, setQ] = useState('')
  const [remove, setRemove] = useState<Project | null>(null)
  const [error, setError] = useState('')
  const [stats, setStats] = useState<Stats>()
  const writer = ['owner', 'editor'].includes(user.role)
  const [confirm, setConfirm] = useState('')
  useEffect(() => {
    void call<Stats>('/stats')
      .then(setStats)
      .catch(() => {})
  }, [projects])
  const space = user.spaces.find((x) => x.id === user.workspace)
  const visible = projects.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const trash = async () => {
    if (!remove || confirm !== remove.name) return
    try {
      await call('/projects/' + remove.id, undefined, 'DELETE')
      setRemove(null)
      await reload()
      notify('项目已移除，素材已进入清理流程')
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <main className="content library">
      <header className="spread">
        <div>
          <p className="overline">
            {space?.name} · {roles[user.role]}
          </p>
          <h1>审片项目</h1>
        </div>
        {writer && (
          <button className="btn primary" onClick={() => newProject()}>
            <Plus size={16} />
            新建项目
          </button>
        )}
      </header>
      <div className="statRow">
        <div>
          <span>已完成分析</span>
          <b>
            {stats?.counts.done ?? 0}
            <small> 个版本</small>
          </b>
        </div>
        <div>
          <span>等待与处理中</span>
          <b>
            {(stats?.counts.queued ?? 0) + (stats?.counts.running ?? 0)}
            <small> 个任务</small>
          </b>
        </div>
        <div>
          <span>最近 100 版 · 分析 P95</span>
          <b>{stats?.p95_ms ? (stats.p95_ms / 1000).toFixed(1) + ' s' : '—'}</b>
        </div>
        <div>
          <span>工作区原片用量</span>
          <b>
            {stats ? bytes(stats.used) : '—'}
            <small>{stats ? ' / ' + bytes(stats.quota) : ''}</small>
          </b>
        </div>
      </div>
      <div className="libraryBar spread">
        <input
          aria-label="搜索项目"
          placeholder="搜索项目名称"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="health">
          <span className={clsx({ off: !stats?.worker_count })}>
            <i />
            {stats?.worker_count || 0} 个处理进程
          </span>
          <span className={clsx({ off: !boot.asr })}>
            <i />
            口播{boot.asr ? '可用' : '未安装'}
          </span>
        </div>
      </div>
      <div className="projects">
        {!visible.length && (
          <div className="sheet">
            <Empty>
              <h2>{q ? '没有匹配的项目' : '从一份商单开始'}</h2>
              <p>
                {q
                  ? '试着换一个关键词。'
                  : writer
                    ? '粘贴商单，核对条款，再上传第一版视频。'
                    : '剪辑师上传的版本会出现在这里。'}
              </p>
              <button className="btn" onClick={demo}>
                查看三版样片 <ArrowRight size={15} />
              </button>
            </Empty>
          </div>
        )}
        {visible.map((p) => {
          const v = p.versions[0]
          return (
            <article className="sheet project" key={p.id}>
              <div className="spread">
                <div className="projectName">
                  <span className="projectIcon">
                    <FileVideo2 size={22} />
                  </span>
                  <div>
                    <h3>{p.name}</h3>
                    <p>
                      {p.contract.rules.length} 条要求 · {p.versions.length} 个版本 · {date(p.created)}
                    </p>
                  </div>
                </div>
                <div className="projectBtns">
                  {writer && (
                    <>
                      <button
                        className="icon"
                        title="复用商单"
                        aria-label="复用商单"
                        onClick={() => newProject(p)}
                      >
                        <Copy size={16} />
                      </button>
                      <button className="btn" disabled={!!v && ongoing(v)} onClick={() => upload(p)}>
                        <Plus size={15} />
                        {v ? '上传新版本' : '上传视频'}
                      </button>
                    </>
                  )}
                  {user.role === 'owner' && (
                    <button
                      className="icon dangerText"
                      title="删除项目"
                      aria-label={'删除 ' + p.name}
                      onClick={() => {
                        setConfirm('')
                        setError('')
                        setRemove(p)
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
              {p.versions.length > 0 ? (
                <div className="versionRows">
                  {p.versions.map((x) => (
                    <button className="rowText" key={x.id} onClick={() => open(p, x)}>
                      <b className="versionTag">V{x.n}</b>
                      <div>
                        <strong>{x.filename}</strong>
                        <p>
                          {x.author} · {bytes(x.size)} · {date(x.created)}
                        </p>
                      </div>
                      <span className={clsx('pill', x.status, x.state)}>
                        {x.state === 'done'
                          ? reviewNames[x.status]
                          : x.stage + (ongoing(x) ? ' ' + x.progress + '%' : '')}
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="hint">等待上传第一版视频</p>
              )}
            </article>
          )
        })}
      </div>
      {remove && (
        <Modal
          title="永久删除这个项目？"
          hint="移除所有版本、商单、复核决定和工作区内的素材。操作日志和摘要保留，已导出的副本不受影响。"
          onClose={() => setRemove(null)}
        >
          <label className="field">
            输入「{remove.name}」确认
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          <ErrorLine text={error} />
          <div className="actions">
            <button className="btn" onClick={() => setRemove(null)}>
              取消
            </button>
            <button className="btn danger" disabled={remove.name !== confirm} onClick={trash}>
              永久删除
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}

export function Settings({
  user,
  boot,
  close,
  exit,
  switched,
  notify,
}: {
  user: User
  boot: Boot
  close: () => void
  exit: () => Promise<void>
  switched: () => Promise<void>
  notify: (s: string) => void
}) {
  const [tab, setTab] = useState('account')
  const [members, people] = useState<Member[]>([])
  const [audit, setAudit] = useState<Audit>()
  const [busy, work] = useState(false)
  const [error, setError] = useState('')
  const owner = user.role === 'owner'
  const protect = async (job: () => Promise<void>) => {
    work(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError(message(e))
    } finally {
      work(false)
    }
  }
  const list = async () => people(await call<Member[]>('/members'))
  useEffect(() => {
    if (tab === 'members') void protect(list)
    if (tab === 'audit') void protect(async () => setAudit(await call<Audit>('/audit')))
  }, [tab])
  const enter = async (id: string) => {
    await call('/workspaces/' + id + '/switch', {})
    await switched()
  }
  const submit =
    (path: string, after: (v: { id: string }) => Promise<void>) => (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      const form = e.currentTarget
      const data = Object.fromEntries(new FormData(form))
      void protect(async () => {
        const result = await call<{ id: string }>(path, data)
        form.reset()
        await after(result)
      })
    }
  return (
    <Modal title="工作区设置" onClose={close} locked={busy}>
      <div className="choices">
        {Object.entries({
          account: '我的账号',
          ...(owner ? { members: '团队成员', audit: '操作日志' } : {}),
        }).map(([k, label]) => (
          <button
            key={k}
            className={tab === k ? 'on' : ''}
            onClick={() => {
              setError('')
              setTab(k)
            }}
            disabled={busy}
          >
            {label}
          </button>
        ))}
      </div>
      <fieldset className="plain" disabled={busy}>
        {tab === 'account' && (
          <>
            <div className="spread accountTitle">
              <b>
                {user.username} · {roles[user.role]}
              </b>
              <button className="quiet" onClick={() => protect(exit)}>
                <LogOut size={15} />
                退出登录
              </button>
            </div>
            <div className="rows">
              {user.spaces.map((s) => (
                <button
                  key={s.id}
                  className="rowText"
                  disabled={s.id === user.workspace}
                  onClick={() => protect(() => enter(s.id))}
                >
                  <CircleDot size={16} />
                  <div>{s.name}</div>
                  {s.id === user.workspace ? <Check size={16} /> : <ChevronRight size={16} />}
                </button>
              ))}
            </div>
            {owner && (
              <form className="inlineForm" onSubmit={submit('/workspaces', (v) => enter(v.id))}>
                <input
                  name="name"
                  placeholder="新工作区名称"
                  aria-label="新工作区名称"
                  required
                  maxLength={60}
                />
                <button className="btn">
                  <FolderPlus size={15} />
                  创建并进入
                </button>
              </form>
            )}
            <p className="hint inline">
              <ShieldCheck size={16} />
              双人复核{boot.four_eyes ? '已开启' : '未开启'} · 登录会话最长 12 小时
            </p>
            <details className="details">
              <summary>
                <KeyRound size={15} /> 修改我的密码
              </summary>
              <form onSubmit={submit('/password', async () => notify('密码已更换，其他会话已退出'))}>
                <Password current name="current" label="原密码" />
                <Password name="new" label="新密码" />
                <button className="btn primary">更换密码</button>
              </form>
            </details>
          </>
        )}
        {tab === 'members' && (
          <>
            <div className="rows">
              {members.map((m) => (
                <div className="rowText" key={m.id}>
                  <div>
                    <strong>{m.username}</strong>
                    <p>{roles[m.role]}</p>
                  </div>
                  {m.role !== 'owner' && (
                    <button
                      className="quiet dangerText"
                      onClick={() => {
                        if (window.confirm('移除 ' + m.username + ' 并撤销其工作区会话？'))
                          void protect(async () => {
                            await call('/members/' + m.id, undefined, 'DELETE')
                            await list()
                          })
                      }}
                    >
                      移除
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p className="hint">
              剪辑师可建项目、上传和重试，审核人可复核及批准，观察员可查看和导出。请通过安全渠道交付初始密码，并要求本人更换。
            </p>
            <form
              onSubmit={submit('/members', async () => {
                await list()
                notify('团队账号已创建')
              })}
            >
              <Username />
              <Password label="初始密码" />
              <label className="field">
                角色
                <select name="role" defaultValue="reviewer">
                  <option value="reviewer">审核人</option>
                  <option value="editor">剪辑师</option>
                  <option value="viewer">观察员</option>
                </select>
              </label>
              <button className="btn primary">
                <UserPlus size={15} />
                添加成员
              </button>
            </form>
          </>
        )}
        {tab === 'audit' && audit && (
          <>
            <div className="summaryBox">
              <h3>
                摘要链{audit.check.valid ? '一致' : '异常'} · 检查 {audit.check.checked} 条
              </h3>
              <p className="mono hash">{audit.check.head || '中断于 ' + audit.check.broken_at}</p>
            </div>
            <div className="auditRows">
              {audit.events.map((a) => (
                <details key={a.seq}>
                  <summary>
                    <time>{date(a.at)}</time>
                    <b>{a.action}</b>
                    <span>{a.actor}</span>
                  </summary>
                  <p className="mono hash">
                    #{a.seq} {a.item}
                    <br />
                    {JSON.stringify(a.detail)}
                    <br />
                    {a.hash}
                  </p>
                </details>
              ))}
            </div>
            {audit.events.length > 0 && audit.events.length % 100 === 0 && (
              <button
                className="btn"
                onClick={() =>
                  protect(async () => {
                    const page = await call<Audit>('/audit?before=' + audit.events.at(-1)!.seq)
                    if (!page.events.length) {
                      notify('已到最早记录')
                      return
                    }
                    setAudit({ ...page, events: [...audit.events, ...page.events] })
                  })
                }
              >
                更早记录
              </button>
            )}
            <p className="hint inline">
              <HelpCircle size={15} />
              摘要用于检测意外更改，不能代替第三方存证。
            </p>
          </>
        )}
      </fieldset>
      <ErrorLine text={error} />
      {busy && <Spin text="请稍候" />}
    </Modal>
  )
}
