import { SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AgentEvent, Cell, ChatItem, DatasetProfile, FolderInfo, Session, SessionMeta, Settings } from '@shared/types'
import { effectiveLocality, modelLabel } from '@shared/catalog'
import { api, errText, uid } from './api'
import { HistoryList } from './components/HistoryList'
import { Preloader } from './components/Preloader'
import { PrivacyStatement } from './components/PrivacyStatement'
import logo from './assets/logo.png'
import { IBot, IChat, IChevron, IClose, IFolder, IGear, IGrid, IPlus, ISearch, ISpark, ITable, IUser } from './components/Icons'
import { AgentAvatar } from './components/AgentAvatar'
import { useAgents } from './agentState'
import { AgentsView } from './views/Agents'
import { FinderView } from './views/Finder'
import { lookTitle, roleInfo } from '@shared/agents'
import { applyAppearance } from './appearance'
import { OpenDataMenu } from './components/OpenDataMenu'
import { CloseButton } from './components/CloseButton'
import { baseName, defaultScopeKey, folderGroups, folderKey, resolveScope, scopeExists, singleTables, toAgentScope } from './scope'
import { ConnectorsView } from './views/Connectors'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Analyst } from './views/Analyst'
import { DashboardsView } from './views/Dashboards'
import { DataView } from './views/Data'
import { LumiLab } from './views/LumiLab'
import { Privacy } from './views/Privacy'
import { Models } from './views/Models'
import { AppearanceView } from './views/Appearance'
import { Providers } from './views/Providers'
import { SettingsView } from './views/Settings'

type View = 'analyst' | 'data' | 'dashboards' | 'finder' | 'lumi' | 'connectors' | 'providers' | 'models' | 'appearance' | 'privacy' | 'settings' | 'statement'

const NAV: { id: View; label: string; Icon: (p: { size?: number }) => JSX.Element; soon?: boolean }[] = [
  { id: 'analyst', label: 'Analyst', Icon: IChat },
  { id: 'data', label: 'Data', Icon: ITable },
  { id: 'dashboards', label: 'Dashboards', Icon: IGrid },
  { id: 'finder', label: 'Find datasets', Icon: ISearch },
  { id: 'lumi', label: 'NeuroTabs Lab', Icon: ISpark, soon: true },
]

/** Pages reached from Settings (not in the sidebar). */
const SETTINGS_PAGES: View[] = ['providers', 'models', 'appearance', 'privacy', 'connectors', 'statement']

function blankSession(): Session {
  const now = new Date().toISOString()
  return { id: `s-${Date.now().toString(36)}-${uid()}`, title: 'New analysis', createdAt: now, updatedAt: now, turns: 0, items: [], cells: [], tables: [] }
}

function makeTitle(q: string): string {
  const t = q.replace(/\s+/g, ' ').trim()
  if (t.length <= 60) return t
  const cut = t.slice(0, 60)
  return cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60).replace(/[,.;:?!-]+$/, '') + '…'
}

const hasContent = (s: Session): boolean => s.items.length > 0 || s.cells.length > 0

/** Apply one streamed agent event to a session. */
function applyEvent(s: Session, e: AgentEvent): Session {
  const items = s.items
  switch (e.type) {
    case 'text-start':
      return { ...s, items: [...items, { id: e.id, kind: 'assistant', text: '', streaming: true }] }
    case 'delta':
      return { ...s, items: items.map((x) => (x.id === e.id ? { ...x, text: (x.text ?? '') + e.text } : x)) }
    case 'text-end':
      return {
        ...s,
        items: e.text ? items.map((x) => (x.id === e.id ? { ...x, text: e.text, streaming: false } : x)) : items.filter((x) => x.id !== e.id)
      }
    case 'cell': {
      const i = s.cells.findIndex((c) => c.id === e.cell.id)
      const cells = i < 0 ? [...s.cells, e.cell] : s.cells.map((c) => (c.id === e.cell.id ? e.cell : c))
      const withStep: ChatItem[] = items.some((x) => x.cellId === e.cell.id) ? items : [...items, { id: uid(), kind: 'step', cellId: e.cell.id }]
      return { ...s, cells, items: withStep }
    }
    case 'receipt':
      return { ...s, items: [...items, { id: uid(), kind: 'receipt', receipt: e.receipt }] }
    case 'note':
      return { ...s, items: [...items, { id: uid(), kind: 'note', text: e.text }] }
    case 'error':
      return { ...s, items: [...items, { id: uid(), kind: 'error', text: e.message }] }
    case 'done':
      return { ...s, items: items.map((x) => (x.streaming ? { ...x, streaming: false } : x)) }
    default:
      return s
  }
}

export default function App(): JSX.Element {
  const [booted, setBooted] = useState(false)
  const [view, setView] = useState<View>('analyst')
  // Chat = the analysis screens; Agent = projects with agents that work on your files. Remembered between launches.
  const [mode, setModeState] = useState<'chat' | 'agent'>(() => (localStorage.getItem('nt-mode') === 'agent' ? 'agent' : 'chat'))
  const [settings, setSettings] = useState<Settings | null>(null)
  const [datasets, setDatasets] = useState<DatasetProfile[]>([])
  // What questions are about: a table name, or "folder:<path>" (see scope.ts).
  const [activeDs, setActiveDs] = useState<string | null>(null)
  const [folders, setFolders] = useState<FolderInfo[]>([])
  const [loadingData, setLoadingData] = useState<string | null>(null)
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({})
  const [history, setHistory] = useState<SessionMeta[]>([])
  const [sessions, setSessions] = useState<Record<string, Session>>(() => {
    const s = blankSession()
    return { [s.id]: s }
  })
  const [currentId, setCurrentId] = useState<string>(() => Object.keys(sessions)[0])
  const [running, setRunning] = useState<Record<string, string>>({})
  const [kernelInfo, setKernelInfo] = useState<string>('starting')
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number>()
  const dirty = useRef(new Set<string>())

  const current = sessions[currentId]
  const status = running[currentId] ?? null

  const notify = useCallback((t: string) => {
    setToast(t)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 5000)
  }, [])

  const ag = useAgents(notify, settings)

  const updateSession = useCallback((id: string, fn: (s: Session) => Session) => {
    setSessions((all) => {
      if (!all[id]) return all
      dirty.current.add(id)
      return { ...all, [id]: fn(all[id]) }
    })
  }, [])

  // Autosave changed sessions (debounced). Empty sessions are not saved, so they never clutter history.
  useEffect(() => {
    const t = window.setTimeout(async () => {
      const ids = [...dirty.current]
      dirty.current.clear()
      let saved = false
      for (const id of ids) {
        const s = sessions[id]
        if (s && hasContent(s)) {
          await api.saveSession({ ...s, items: s.items.map((x) => (x.streaming ? { ...x, streaming: false } : x)) })
          saved = true
        }
      }
      if (saved) setHistory(await api.listSessions())
    }, 500)
    return () => window.clearTimeout(t)
  }, [sessions])

  // Appearance: fonts and text size.
  useEffect(() => {
    if (settings) applyAppearance(settings)
  }, [settings?.font, settings?.codeFont, settings?.textSize]) // eslint-disable-line react-hooks/exhaustive-deps

  // Appearance: resolve 'system' with the OS setting and keep <html data-theme> in sync.
  useEffect(() => {
    const pref = settings?.theme ?? 'dark'
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const root = document.documentElement
      const next = pref === 'system' ? (mq.matches ? 'dark' : 'light') : pref
      if (root.dataset.theme === next) return
      root.classList.add('theme-switching')
      root.dataset.theme = next
      window.setTimeout(() => root.classList.remove('theme-switching'), 260)
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings?.theme])

  const refreshDatasets = useCallback(async (): Promise<DatasetProfile[]> => {
    try {
      const [ds, fs] = await Promise.all([api.datasets(), api.folders().catch(() => [] as FolderInfo[])])
      setDatasets(ds)
      setFolders(fs)
      setActiveDs((cur) => (cur && scopeExists(ds, cur) ? cur : defaultScopeKey(ds)))
      return ds
    } catch {
      return []
    }
  }, [])

  const startKernel = useCallback(() => {
    setKernelInfo('starting')
    api
      .startKernel()
      .then((k) => {
        setKernelInfo(`Python ${k.python}`)
        refreshDatasets()
      })
      .catch((e) => setKernelInfo(`error: ${errText(e)}`))
  }, [refreshDatasets])

  useEffect(() => {
    api.getSettings().then(setSettings)
    api.listSessions().then(setHistory)
  }, [])

  // Start the Python kernel only after the startup check has passed (or was completed).
  useEffect(() => {
    if (!booted) return
    api.getSettings().then(setSettings)
    startKernel()
  }, [booted, startKernel])

  useEffect(
    () =>
      api.onAgentEvent(({ sessionId, event }) => {
        if (event.type === 'status') setRunning((r) => ({ ...r, [sessionId]: event.text }))
        else if (event.type === 'done')
          setRunning((r) => {
            const { [sessionId]: _, ...rest } = r
            return rest
          })
        updateSession(sessionId, (s) => ({ ...applyEvent(s, event), updatedAt: new Date().toISOString() }))
        if (event.type === 'cell' && event.cell.status !== 'running') refreshDatasets()
      }),
    [updateSession, refreshDatasets]
  )

  const [finderQuery, setFinderQuery] = useState('')
  const chooseMode = useCallback(
    (m: 'chat' | 'agent') => {
      setModeState(m)
      localStorage.setItem('nt-mode', m)
      // Leave a settings page, so the screen of the chosen mode shows.
      setView((v) => (SETTINGS_PAGES.includes(v) || v === 'settings' ? 'analyst' : v))
      if (m === 'chat') refreshDatasets()
    },
    [refreshDatasets]
  )

  // Ctrl+Shift+A switches between Chat and Agent.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        chooseMode(mode === 'agent' ? 'chat' : 'agent')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, chooseMode])

  const ask = async (q: string): Promise<void> => {
    const id = currentId
    // What the user selected (a table, or a whole folder) is what this question is about.
    const scope = resolveScope(datasets, activeDs, folders)
    const one = scope?.kind === 'table' ? scope.tables[0] : undefined
    updateSession(id, (s) => ({
      ...s,
      title: s.turns === 0 ? makeTitle(q) : s.title,
      turns: s.turns + 1,
      updatedAt: new Date().toISOString(),
      dataset: scope?.key ?? s.dataset,
      // A table that came from a folder is remembered through its folder, so reopening the analysis does not load it twice.
      tables: one?.path && !one.folder && !s.tables.some((x) => x.name === one.name) ? [...s.tables, { name: one.name, path: one.path, sheet: one.sheet ?? undefined }] : s.tables,
      folders: (scope?.group?.folder ?? one?.folder) && !(s.folders ?? []).includes((scope?.group?.folder ?? one?.folder) as string) ? [...(s.folders ?? []), (scope?.group?.folder ?? one?.folder) as string] : s.folders,
      items: [...s.items, { id: uid(), kind: 'user', text: q }]
    }))
    setRunning((r) => ({ ...r, [id]: 'Starting' }))
    try {
      await api.runAgent(id, q, scope ? toAgentScope(scope) : undefined, sessions[id]?.mode === 'ds')
    } catch (e) {
      updateSession(id, (s) => ({ ...s, items: [...s.items, { id: uid(), kind: 'error', text: errText(e) }] }))
      setRunning((r) => {
        const { [id]: _, ...rest } = r
        return rest
      })
    }
  }

  const setCells = useCallback(
    (fn: SetStateAction<Cell[]>) => updateSession(currentId, (s) => ({ ...s, cells: typeof fn === 'function' ? fn(s.cells) : fn })),
    [currentId, updateSession]
  )

  const runCell = async (id: string, source: string): Promise<boolean> => {
    const sid = currentId
    const patch = (fn: (c: Cell) => Cell): void => updateSession(sid, (s) => ({ ...s, cells: s.cells.map((c) => (c.id === id ? fn(c) : c)) }))
    // Keep the AI's version the first time the user changes it, so it can be restored.
    patch((c) => ({ ...c, originalSource: c.originalSource ?? (c.origin === 'ai' && c.source !== source ? c.source : undefined), source, status: 'running', outputs: [] }))
    try {
      const r = await api.exec(source)
      patch((c) => ({ ...c, status: r.ok ? 'done' : 'error', outputs: r.outputs, durationMs: r.durationMs }))
      refreshDatasets()
      return r.ok
    } catch (e) {
      patch((c) => ({ ...c, status: 'error', outputs: [{ type: 'error', ename: 'KernelError', evalue: errText(e), traceback: '' }] }))
      return false
    }
  }

  const openData = async (sample = false): Promise<void> => {
    if (sample) setLoadingData('Loading the demo cohort…')
    try {
      const loaded = sample ? [await api.loadSample()] : await api.openData()
      if (!loaded.length) return
      await refreshDatasets()
      setActiveDs(loaded[0].name)
      const pii = loaded.flatMap((d) => d.columns.filter((c) => c.piiFlags.length).map((c) => c.name))
      notify(
        `Loaded ${loaded.map((d) => `${d.name} · ${d.rows.toLocaleString()} rows`).join(', ')}` +
          (pii.length ? ` · ${pii.length} possibly identifying column${pii.length > 1 ? 's' : ''} (${pii.slice(0, 3).join(', ')}) kept local` : '')
      )
    } catch (e) {
      notify(`Could not load: ${errText(e)}`)
    } finally {
      if (sample) setLoadingData(null)
    }
  }

  /** Close tables or a folder in memory. The files on disk are not touched. */
  const closeData = async (target: { names?: string[]; folder?: string }, label: string): Promise<void> => {
    try {
      const closed = await api.closeData(target)
      // Forget it in this analysis too, so reopening the analysis later does not bring it back.
      const gone = new Set(closed)
      updateSession(currentId, (s) => ({
        ...s,
        tables: s.tables.filter((t) => !gone.has(t.name)),
        folders: target.folder ? (s.folders ?? []).filter((f) => f !== target.folder) : s.folders
      }))
      await refreshDatasets()
      notify(`Closed ${label}. The file${closed.length === 1 ? ' is' : 's are'} not changed; open ${closed.length === 1 ? 'it' : 'them'} again any time.`)
    } catch (e) {
      notify(`Could not close ${label}: ${errText(e)}`)
    }
  }

  const openFolder = async (): Promise<void> => {
    setLoadingData('Reading folder…')
    try {
      const r = await api.openFolder()
      if (!r) return
      await refreshDatasets()
      const n = r.tables.length
      if (n === 0) {
        const other = Object.entries(r.ignored).map(([ext, c]) => `${c} ${ext}`).join(', ')
        notify(`No tables found in ${r.name}${other ? ` (it holds ${other})` : ''}. Tables are CSV, TSV, Excel and Parquet files.`)
        return
      }
      setActiveDs(folderKey(r.folder))
      setOpenFolders((o) => ({ ...o, [r.folder]: true }))
      const pii = r.tables.flatMap((t) => t.columns.filter((c) => c.piiFlags.length)).length
      notify(
        `Loaded ${n} table${n === 1 ? '' : 's'} from ${r.name}` +
          (r.skipped.length ? ` · ${r.skipped.length} file${r.skipped.length === 1 ? '' : 's'} not loaded (see Data)` : '') +
          (r.limitHit ? ' · folder limit reached' : '') +
          (pii ? ` · ${pii} possibly identifying column${pii === 1 ? '' : 's'} kept local` : '')
      )
    } catch (e) {
      notify(`Could not read the folder: ${errText(e)}`)
    } finally {
      setLoadingData(null)
    }
  }

  // Search agent projects (names, agents, files and the conversation), debounced like the chat history.
  const [agQuery, setAgQuery] = useState('')
  const [agHits, setAgHits] = useState<Set<string> | null>(null)
  useEffect(() => {
    if (!agQuery.trim()) return setAgHits(null)
    const t = window.setTimeout(() => api.searchAgentProjects(agQuery).then((ids) => setAgHits(new Set(ids))), 180)
    return () => window.clearTimeout(t)
  }, [agQuery, ag.metas])
  const agVisible = agHits ? ag.metas.filter((m) => agHits.has(m.id)) : ag.metas

  const setDsMode = (on: boolean, id = currentId): void => updateSession(id, (s) => ({ ...s, mode: on ? 'ds' : undefined }))

  const newChat = (mode?: 'ds'): void => {
    setView('analyst')
    // Reuse the current session if it is still empty.
    if (current && !hasContent(current)) {
      if ((current.mode ?? undefined) !== mode) setDsMode(mode === 'ds')
      return
    }
    const s = { ...blankSession(), mode }
    setSessions((all) => ({ ...all, [s.id]: s }))
    setCurrentId(s.id)
  }

  const openSession = async (id: string): Promise<void> => {
    setView('analyst')
    let s: Session | null | undefined = sessions[id]
    if (!s) {
      s = await api.getSession(id)
      if (!s) {
        notify('That analysis could not be opened.')
        setHistory(await api.listSessions())
        return
      }
      const loaded = s
      setSessions((all) => ({ ...all, [id]: loaded }))
    }
    // Drop the empty session we are leaving.
    setSessions((all) => {
      const cur = all[currentId]
      if (cur && currentId !== id && !hasContent(cur)) {
        const { [currentId]: _, ...rest } = all
        return rest
      }
      return all
    })
    setCurrentId(id)
    // Reopen the tables and folders this analysis used, if they are not loaded any more.
    const loadedNames = new Set(datasets.map((d) => d.name))
    const missing = s.tables.filter((t) => !loadedNames.has(t.name))
    const missingFolders = (s.folders ?? []).filter((f) => !datasets.some((d) => d.folder === f))
    if (missing.length || missingFolders.length) {
      const failed: string[] = []
      const reopened: string[] = []
      for (const t of missing) {
        try {
          await api.loadTable(t.path, t.name, t.sheet)
          reopened.push(t.name)
        } catch {
          failed.push(t.name)
        }
      }
      for (const f of missingFolders) {
        try {
          await api.loadFolder(f)
          reopened.push(baseName(f))
        } catch {
          failed.push(baseName(f))
        }
      }
      await refreshDatasets()
      notify(
        failed.length
          ? `Could not reopen ${failed.join(', ')}: it may have moved. Earlier results are still shown.`
          : `Reopened ${reopened.join(', ')} for this analysis.`
      )
    }
    // Go back to what this analysis was last about.
    const last = s.dataset ?? (s.tables.length ? s.tables[s.tables.length - 1].name : undefined)
    if (last) {
      const now = await api.datasets().catch(() => [] as DatasetProfile[])
      if (scopeExists(now, last)) setActiveDs(last)
    }
  }

  const patchSession = async (id: string, patch: { title?: string; pinned?: boolean }): Promise<void> => {
    // Keep the in-memory copy in step, so a later autosave does not undo the change.
    setSessions((all) => (all[id] ? { ...all, [id]: { ...all[id], ...patch } } : all))
    setHistory(await api.patchSession(id, patch))
  }

  const removeSession = async (id: string): Promise<void> => {
    setHistory(await api.deleteSession(id))
    setRunning((r) => {
      const { [id]: _, ...rest } = r
      return rest
    })
    setSessions((all) => {
      const { [id]: _, ...rest } = all
      return rest
    })
    if (id === currentId) {
      const s = blankSession()
      setSessions((all) => ({ ...all, [s.id]: s }))
      setCurrentId(s.id)
    }
  }

  /** A dataset from the finder: attach it, then work on it with Lamda (or in the chosen project). */
  const useDataset = async (path: string, projectId: string | null, title: string): Promise<void> => {
    const files = await api.attachAgentFiles([{ path }])
    chooseMode('agent')
    setView('analyst')
    const ds = roleInfo('scientist')
    const lamda = { role: ds.role, name: ds.defaultName, color: ds.color, tone: 'friendly' as const }
    if (projectId) await ag.addFilesTo(projectId, files, { look: lamda, autonomy: ds.autonomy })
    else await ag.create(lamda, ds.autonomy, files, title.slice(0, 60))
  }

  const provider = settings?.providers.find((p) => p.id === settings.activeProviderId)
  const activeLocality = provider ? effectiveLocality(provider, provider.model) : 'cloud'
  const kernelOk = kernelInfo.startsWith('Python')
  const runningIds = useMemo(() => new Set(Object.keys(running)), [running])

  const showAgents = mode === 'agent' && !SETTINGS_PAGES.includes(view) && view !== 'settings'

  if (!booted) return <Preloader onDone={() => setBooted(true)} />

  return (
    <div className="app">
      <div className="titlebar" />
      <aside className="sidebar">
        <div className="brand">
          <img className="logo" src={logo} alt="" />
          <div>
            <div className="brand-name">NeuroTabs Studio</div>
            <div className="brand-sub">private data workspace</div>
          </div>
        </div>
        <div className="mode-toggle" role="tablist" aria-label="Mode">
          <button role="tab" aria-selected={mode === 'chat'} className={mode === 'chat' ? 'on' : ''} onClick={() => chooseMode('chat')} title="Ask questions about your data (Ctrl+Shift+A switches)">
            <IChat size={14} /> Chat
          </button>
          <button role="tab" aria-selected={mode === 'agent'} className={mode === 'agent' ? 'on' : ''} onClick={() => chooseMode('agent')} title="Let an agent work on your files, with your approval (Ctrl+Shift+A switches)">
            <IBot size={15} /> Agent
          </button>
        </div>
        {mode === 'agent' ? (
          <>
            <button
              className="new-btn"
              onClick={() => {
                setView('analyst')
                ag.startPicking()
              }}
            >
              <IPlus size={15} /> New agent project
            </button>
            <div className="side-title ag-side-title">Agent projects</div>
            {ag.metas.length > 0 && (
              <label className="hist-search ag-search">
                <ISearch size={13} />
                <input placeholder="Search projects" value={agQuery} onChange={(e) => setAgQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAgQuery('')} />
                {agQuery && (
                  <button className="hist-clear" onClick={() => setAgQuery('')} title="Clear">
                    <IClose size={11} />
                  </button>
                )}
              </label>
            )}
            <div className="ag-projects">
              {ag.metas.length === 0 && <div className="side-empty">No projects yet. Choose an agent to start one.</div>}
              {agHits && agVisible.length === 0 && <div className="side-empty">No project matches "{agQuery}".</div>}
              {agVisible.map((m) => (
                <button
                  key={m.id}
                  className={`ag-proj-item ${ag.currentId === m.id && !ag.picking && view === 'analyst' ? 'on' : ''}`}
                  onClick={() => {
                    setView('analyst')
                    ag.open(m.id)
                  }}
                  title={`${m.name}\n${lookTitle(m.look)}`}
                >
                  <AgentAvatar role={m.look.role} color={m.look.color} avatar={m.look.avatar} size={28} state={ag.runningIds.has(m.id) ? 'working' : 'idle'} />
                  <span className="ag-proj-text">
                    <span className="ag-proj-name">{m.name}</span>
                    <span className="ag-proj-sub">
                      {m.look.name} · {lookTitle(m.look)}
                    </span>
                  </span>
                  {ag.runningIds.has(m.id) && <span className="pulse-dot" />}
                </button>
              ))}
            </div>
            <div className="ag-side-note">
              <b>Agent mode</b>
              <span>Agents work on files in a project. You see each step and approve every change before it is saved.</span>
            </div>
          </>
        ) : (
          <>
        <button className="new-btn" onClick={() => newChat()}>
          <IPlus size={15} /> New analysis
        </button>
        <nav>
          {NAV.map(({ id, label, Icon, soon }) => (
            <button key={id} className={`nav ${view === id ? 'on' : ''}`} onClick={() => setView(id)}>
              <Icon size={16} />
              <span>{label}</span>
              {soon && <span className="soon">soon</span>}
            </button>
          ))}
        </nav>

        <HistoryList
          sessions={history}
          currentId={view === 'analyst' ? currentId : null}
          running={runningIds}
          onOpen={openSession}
          onDelete={removeSession}
          onPatch={patchSession}
        />

        <div className="side-tables">
          <div className="side-title">
            Data
            <OpenDataMenu onTable={() => openData()} onFolder={openFolder} />
          </div>
          {loadingData && (
            <div className="side-loading">
              <span className="spinner sm" /> {loadingData}
            </div>
          )}
          {datasets.length === 0 && !loadingData && <div className="side-empty">Nothing open yet</div>}
          {folderGroups(datasets, folders).map((g) => {
            const key = folderKey(g.folder)
            const open = openFolders[g.folder] ?? false
            return (
              <div key={g.folder}>
                <button
                  className={`side-ds side-folder ${activeDs === key ? 'on' : ''}`}
                  title={`${g.folder}\n${g.tables.length} tables`}
                  onClick={() => {
                    setActiveDs(key)
                    setView('analyst')
                  }}
                >
                  <span
                    className={`chev side-chev ${open ? 'open' : ''}`}
                    role="button"
                    title={open ? 'Hide tables' : 'Show tables'}
                    onClick={(e) => {
                      e.stopPropagation()
                      setOpenFolders((o) => ({ ...o, [g.folder]: !open }))
                    }}
                  >
                    <IChevron size={11} />
                  </span>
                  <IFolder size={14} />
                  <span className="ds-name">{g.name}</span>
                  <span className="ds-dim">{g.tables.length} tables</span>
                  <CloseButton title="Close this folder" onClose={() => closeData({ folder: g.folder }, `folder ${g.name}`)} />
                </button>
                {open &&
                  g.tables.map((d) => (
                    <button
                      key={d.name}
                      className={`side-ds side-child ${activeDs === d.name ? 'on' : ''}`}
                      title={`${d.file ?? d.path}${d.sheet ? ` [${d.sheet}]` : ''}`}
                      onClick={() => {
                        setActiveDs(d.name)
                        setView('analyst')
                      }}
                    >
                      <span className="ds-name">{d.name}</span>
                      <span className="ds-dim">
                        {d.rows.toLocaleString()} × {d.cols}
                      </span>
                      <CloseButton title="Close this table" onClose={() => closeData({ names: [d.name] }, d.name)} />
                    </button>
                  ))}
              </div>
            )
          })}
          {singleTables(datasets).map((d) => (
            <button
              key={d.name}
              className={`side-ds ${activeDs === d.name ? 'on' : ''}`}
              title={d.path}
              onClick={() => {
                setActiveDs(d.name)
                setView('analyst')
              }}
            >
              <span className="ds-name">{d.name}</span>
              <span className="ds-dim">
                {d.rows.toLocaleString()} × {d.cols}
              </span>
              <CloseButton title="Close this table" onClose={() => closeData({ names: [d.name] }, d.name)} />
            </button>
          ))}
        </div>
          </>
        )}
        <div className="side-foot">
          <button
            className="status-strip"
            onClick={() => setView('settings')}
            title={`${kernelOk ? `Local kernel: ${kernelInfo}` : 'Kernel: ' + kernelInfo}\n${provider ? `AI model: ${provider.model ? modelLabel(provider.model) : '(none)'} · ${provider.name} (${activeLocality})` : 'No AI model chosen'}\n${settings?.privacyMode === 'strict' ? 'Privacy: strict, local models only' : 'Privacy: rows never leave this computer'}`}
          >
            <span className={`dot ${kernelOk ? 'ok' : kernelInfo.startsWith('error') ? 'bad' : 'idle'}`} />
            <span className="strip-text">{kernelOk ? kernelInfo : kernelInfo.startsWith('error') ? 'Python error' : 'Starting…'}</span>
            <span className={`dot ${provider ? (activeLocality === 'local' ? 'ok' : 'cloud') : 'bad'}`} />
            <span className="strip-text">{provider ? (provider.model ? modelLabel(provider.model) : provider.name) : 'No AI model'}</span>
          </button>
          <div className="account-row">
            <button className="account-btn" onClick={() => setView('settings')} title="Account and teams">
              <span className="avatar">
                <IUser size={14} />
              </span>
              <span className="account-text">
                <span>Local profile</span>
                <span className="account-sub">Sign in · Teams soon</span>
              </span>
            </button>
            <button className={`icon-btn gear ${view === 'settings' || SETTINGS_PAGES.includes(view) ? 'on' : ''}`} onClick={() => setView('settings')} title="Settings">
              <IGear size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="content">
        {showAgents && settings && (
          <div key={`agents-${ag.picking ? 'pick' : ag.currentId}`} className="view-anim">
            <ErrorBoundary label="Agent mode" reset={`${ag.picking}-${ag.currentId}`}>
              <AgentsView ag={ag} settings={settings} setSettings={setSettings} goProviders={() => setView('providers')} goModels={() => setView('models')} goStatement={() => setView('statement')} notify={notify} />
            </ErrorBoundary>
          </div>
        )}
        <div key={view === 'analyst' ? `analyst-${currentId}` : view} className="view-anim" style={showAgents ? { display: 'none' } : undefined}>
          {SETTINGS_PAGES.includes(view) && (
            <button className="back-link" onClick={() => setView('settings')}>
              <span className="back-chev">
                <IChevron size={12} />
              </span>
              Settings
            </button>
          )}
          {view === 'analyst' && settings && current && (
            <Analyst
              title={hasContent(current) ? current.title : 'New analysis'}
              onRename={(t) => patchSession(currentId, { title: t })}
              settings={settings}
              datasets={datasets}
              activeDs={activeDs}
              setActiveDs={setActiveDs}
              cells={current.cells}
              setCells={setCells}
              items={current.items}
              status={status}
              onAsk={ask}
              onRunCell={runCell}
              onOpenData={openData}
              onOpenFolder={openFolder}
              onFindData={(q) => {
                setFinderQuery(q)
                setView('finder')
              }}
              folders={folders}
              onCancel={() => api.cancelAgent(currentId)}
              onRestartKernel={() =>
                api.restartKernel().then(() => {
                  refreshDatasets()
                  notify('Kernel restarted: variables cleared. Reopen your tables.')
                })
              }
              onExport={async () => {
                const f = await api.exportNotebook(current.cells)
                if (f) notify(`Saved ${f}. It holds your code and notes only: no results and none of your data.`)
              }}
              goProviders={() => setView('providers')}
              goModels={() => setView('models')}
              setSettings={setSettings}
              goStatement={() => setView('statement')}
              goConnectors={() => setView('connectors')}
              dsMode={current.mode === 'ds'}
              onToggleDs={() => setDsMode(current.mode !== 'ds')}
            />
          )}
          {view === 'data' && <DataView datasets={datasets} folders={folders} onOpen={openData} onOpenFolder={openFolder} onClose={closeData} loading={loadingData} />}
          {view === 'dashboards' && <DashboardsView settings={settings} datasets={datasets} activeDs={activeDs} setActiveDs={setActiveDs} notify={notify} goData={() => setView('data')} />}
          {view === 'finder' && settings && <FinderView settings={settings} query={finderQuery} setQuery={setFinderQuery} projects={ag.metas} onUse={useDataset} />}
          {view === 'lumi' && <LumiLab datasets={datasets} />}
          {view === 'connectors' && <ConnectorsView />}
          {view === 'statement' && (
            <div className="page">
              <div className="page-head">
                <div>
                  <h1>Privacy statement</h1>
                </div>
              </div>
              <PrivacyStatement />
            </div>
          )}
          {view === 'settings' && settings && (
            <SettingsView settings={settings} setSettings={setSettings} goProviders={() => setView('providers')} goModels={() => setView('models')} goAppearance={() => setView('appearance')} goPrivacy={() => setView('privacy')} goStatement={() => setView('statement')} goConnectors={() => setView('connectors')} />
          )}
          {view === 'providers' && settings && <Providers settings={settings} setSettings={setSettings} go={setView} notify={notify} />}
          {view === 'appearance' && settings && <AppearanceView settings={settings} setSettings={setSettings} />}
          {view === 'models' && settings && <Models settings={settings} setSettings={setSettings} go={setView} notify={notify} />}
          {view === 'privacy' && settings && (
            <Privacy
              goStatement={() => setView('statement')}
              settings={settings}
              setSettings={(s) => {
                setSettings(s)
                if (s.pythonPath !== settings.pythonPath) startKernel()
              }}
            />
          )}
        </div>
      </main>
      {toast && (
        <div className="toast" key={toast}>
          {toast}
        </div>
      )}
    </div>
  )
}
