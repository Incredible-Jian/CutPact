import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Clapperboard,
  FlaskConical,
  FolderKanban,
  Laptop,
  LayoutGrid,
  RefreshCw,
} from 'lucide-react'
import type { Boot, Contract, Project, Reviewed, User, Version } from './types'
import { call, message, ongoing, publicOnly, session, fileUrl, order } from './service'
import { Brand, ErrorLine, GitHub, Spin, useNotice } from './ui'
import { Review } from './Review'
import { Lab } from './Lab'
import { demoAsset } from './assets'
import { Guide, Install, Library, Login, Settings } from './Account'
import { Intake, Queue, Upload } from './Intake'
import './style.css'

type Dialog = '' | 'login' | 'install' | 'settings' | 'new' | 'upload' | 'guide' | 'lab'
type Page = 'sample' | 'library' | 'version'
const blank: Boot = { needs_setup: false, requires_code: false, llm: false, asr: false, four_eyes: false }
const initial = () => new URLSearchParams(location.hash.slice(1))

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [boot, configure] = useState<Boot>(blank)
  const [ready, setReady] = useState(false)
  const [failure, fail] = useState('')
  const [dialog, popup] = useState<Dialog>('')
  const [demo, setDemo] = useState<Project>()
  const [projects, setProjects] = useState<Project[]>([])
  const [page, route] = useState<Page>('sample')
  const [project, select] = useState<Project>()
  const [vid, setId] = useState('v1')
  const [real, assign] = useState<Version>()
  const [template, clone] = useState<Contract>()
  const [notice, notify] = useNotice()
  const sample = page === 'sample'
  const active = sample ? demo : project
  const cut = sample ? demo?.versions.find((item) => item.id === vid) : real?.id === vid ? real : undefined
  const close = () => popup('')
  const list = useCallback(async () => {
    const rows = await call<Project[]>('/projects')
    setProjects(rows)
    return rows
  }, [])
  const samplePage = (id = 'v1') => {
    route('sample')
    setId(id)
    popup('')
    select(undefined)
    assign(undefined)
    fail('')
  }
  const library = async () => {
    close()
    route('library')
    setId('')
    select(undefined)
    assign(undefined)
    fail('')
    try {
      await list()
    } catch (e) {
      fail(message(e))
    }
  }
  const where = (p: Project, v: Version) => {
    select(p)
    setId(v.id)
    route('version')
    close()
    fail('')
  }
  const loadUser = async () => {
    const me = await call<User>('/me')
    session(me)
    setUser(me)
    configure(await call<Boot>('/bootstrap'))
    return me
  }
  const forget = () => {
    session(null)
    setUser(null)
    setProjects([])
    samplePage()
  }
  const start = async () => {
    try {
      const args = initial()
      const req = fetch(demoAsset('./showcase/project.json')).then(async (res) => {
        if (!res.ok) throw Error()
        const p = (await res.json()) as Project
        setDemo(p)
        // Warm only the opening evidence image for each public example, not the movies.
        if (publicOnly) {
          for (const version of p.versions) {
            const report = version.report
            if (!report) continue
            const top = [...report.findings].sort((a, b) => order(a) - order(b))[0]
            const first = top?.evidence[0] || report.findings.find((f) => f.evidence.length)?.evidence[0]
            const frame = first && report.evidence[first]?.frame
            if (!frame) continue
            const photo = new Image()
            photo.fetchPriority = version.id === (args.get('demo') ?? 'v1') ? 'high' : 'low'
            photo.src = fileUrl(version, frame)
          }
        }
        return p
      })
      let me: User | null = null
      if (!publicOnly) {
        const context = await call<Boot & { signed_in?: boolean }>('/bootstrap')
        configure(context)
        if (context.signed_in) {
          try {
            me = await loadUser()
          } catch {
            session(null)
          }
        }
      }
      const p = await req
      if (me && args.get('demo') === null) {
        const items = await list()
        const target = args.get('cut')
        const chosen = items.find((o) => o.versions.some((v) => v.id === target))
        if (chosen)
          where(
            chosen,
            chosen.versions.find((v) => v.id === target)!,
          )
        else {
          route('library')
          setId('')
        }
      } else samplePage(p.versions.find((x) => x.id === args.get('demo'))?.id)
      if (args.get('lab') === '1') popup('lab')
    } catch (e) {
      fail(message(e))
    } finally {
      setReady(true)
    }
  }
  useEffect(() => {
    void start()
    const expired = () => {
      forget()
      popup('login')
      notify('会话已过期，请重新登录')
    }
    window.addEventListener('session-expired', expired)
    return () => window.removeEventListener('session-expired', expired)
  }, [])
  useEffect(() => {
    if (!ready) return
    const hash = sample ? 'demo=' + vid : page === 'version' ? 'cut=' + vid : 'projects'
    history.replaceState(null, '', '#' + hash + (dialog === 'lab' && sample ? '&lab=1' : ''))
    document.title = (page === 'library' ? '审片项目' : active?.name || '视频审片台') + ' · 帧契 CutPact'
  }, [ready, page, vid, active?.name, sample, dialog])
  useEffect(() => {
    if (page !== 'library' || !user || !projects.some((p) => p.versions.some(ongoing))) return
    const timer = setTimeout(() => void list().catch((e) => fail(message(e))), 3200)
    return () => clearTimeout(timer)
  }, [page, projects, list, user])
  useEffect(() => {
    if (!vid || sample || !user) return
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const v = await call<Version>('/versions/' + vid, undefined, 'GET', ctrl.signal)
        if (ctrl.signal.aborted) return
        assign(v)
        fail('')
        if (ongoing(v)) timer = setTimeout(load, 1100)
        else {
          select((old) => old && { ...old, versions: old.versions.map((x) => (x.id === v.id ? v : x)) })
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          fail(message(e))
          timer = setTimeout(load, 4000)
        }
      }
    }
    void load()
    return () => {
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [vid, sample, user])
  const refresh = async () => {
    const v = await call<Version>('/versions/' + vid)
    assign(v)
    if (ongoing(v)) setUser((u) => u && { ...u })
  }
  const home = () => (user ? void library() : samplePage())
  const actions = () => (publicOnly ? popup('install') : user ? void library() : popup('login'))
  const showUpload = (p: Project) => {
    select(p)
    popup('upload')
  }
  const update = (v: Reviewed) =>
    setDemo((o) => o && { ...o, versions: o.versions.map((x) => (x.id === v.id ? v : x)) })
  const account = async () => {
    await loadUser()
    await library()
  }
  return (
    <>
      <nav className="navbar">
        <div className="navInner">
          <div className="navLeft">
            <button className="logoBtn" aria-label="帧契 CutPact 首页" onClick={home}>
              <Brand />
            </button>
            <span className="navDivider" />
            {user && (
              <button className={'navItem ' + (!sample ? 'on' : '')} onClick={() => void library()}>
                <FolderKanban size={16} />
                我的项目
              </button>
            )}
            <button className={'navItem ' + (sample ? 'on' : '')} onClick={() => samplePage()}>
              <Clapperboard size={16} />
              {user ? '交互样片' : '样片审阅'}
            </button>
          </div>
          <div className="navRight">
            <button className="quiet labBtn" onClick={() => popup('lab')} aria-label="选帧实验室">
              <FlaskConical size={16} />
              <span>选帧实验室</span>
            </button>
            <button className="quiet guideBtn" onClick={() => popup('guide')} aria-label="使用指引">
              <CircleHelp size={16} />
              <span>使用指引</span>
            </button>
            {!user ? (
              <>
                <GitHub />
                {import.meta.env.MODE === 'showcase' ? (
                  <a className="btn installBtn primary" href="#check">
                    <Laptop size={16} />
                    检查我的视频
                  </a>
                ) : (
                  <button className="btn installBtn" onClick={actions}>
                    <Laptop size={16} />
                    {publicOnly ? '本地使用' : boot.needs_setup ? '开始审片' : '登录'}
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </>
            ) : (
              <button className="btn accountBtn" onClick={() => popup('settings')}>
                <span className="avatar">{user.username[0].toUpperCase()}</span>
                <span>{user.username}</span>
                <ChevronDown size={14} />
              </button>
            )}
          </div>
        </div>
      </nav>
      {failure && (
        <div className="content fail">
          <ErrorLine text={failure} />
          <button className="quiet" onClick={() => location.reload()}>
            <RefreshCw size={14} />
            重新加载
          </button>
          {user && (
            <button className="quiet" onClick={home}>
              <LayoutGrid size={14} />
              回到项目
            </button>
          )}
        </div>
      )}
      {!ready || (!failure && page !== 'library' && !cut) ? (
        <div className="loadScreen">
          <Spin text="正在载入审阅台" />
        </div>
      ) : page === 'library' && user ? (
        <Library
          projects={projects}
          user={user}
          boot={boot}
          open={where}
          reload={async () => {
            await list()
          }}
          newProject={(p) => {
            clone(p?.contract)
            popup('new')
          }}
          upload={showUpload}
          demo={() => samplePage()}
          notify={notify}
        />
      ) : active && cut && cut.state === 'done' && cut.report ? (
        <Review
          key={cut.id}
          user={user}
          fourEyes={boot.four_eyes}
          project={active}
          cut={cut as Reviewed}
          go={(id) => {
            setId(id)
            fail('')
          }}
          refresh={refresh}
          update={update}
          exit={home}
          upload={() => showUpload(active)}
          notify={notify}
        />
      ) : active && cut && user ? (
        <Queue
          v={cut}
          back={home}
          writer={['owner', 'editor'].includes(user.role)}
          refresh={refresh}
          openUpload={() => showUpload(active)}
        />
      ) : null}
      {dialog === 'lab' && <Lab close={close} />}
      {dialog === 'guide' && <Guide close={close} />}
      {dialog === 'install' && <Install close={close} />}
      {dialog === 'login' && !publicOnly && <Login boot={boot} close={close} success={account} />}
      {dialog === 'settings' && user && (
        <Settings
          user={user}
          boot={boot}
          close={close}
          exit={async () => {
            await call('/logout', {})
            forget()
          }}
          switched={account}
          notify={notify}
        />
      )}
      {dialog === 'new' && user && (
        <Intake
          boot={boot}
          close={close}
          created={(p) => {
            setProjects([p, ...projects])
            showUpload(p)
          }}
          template={template}
        />
      )}
      {dialog === 'upload' && project && user && (
        <Upload
          boot={boot}
          project={project}
          close={() => {
            close()
            if (page === 'library') void list()
          }}
          done={(v) => {
            where({ ...project, versions: [v, ...project.versions.filter((x) => x.id !== v.id)] }, v)
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  )
}
const root = createRoot(document.getElementById('root')!)
if (import.meta.env.MODE === 'showcase') {
  let request = 0
  function show() {
    const key = ++request
    window.scrollTo(0, 0)
    if (initial().has('demo') || initial().get('lab') === '1') {
      root.render(<App key={key} />)
      return
    }
    root.render(
      <main className="content">
        <Spin text="正在打开本机快检" />
      </main>,
    )
    void import('./quick/Quick')
      .then(({ Quick }) => {
        if (request === key) root.render(<Quick />)
      })
      .catch(() => {
        if (request === key)
          root.render(
            <main className="content">
              <ErrorLine text="网页未加载完整，请检查网络后刷新。" />
              <a className="btn" href="#demo=v1">
                看三版样片
              </a>
            </main>,
          )
      })
  }
  window.addEventListener('hashchange', show)
  show()
} else root.render(<App />)
