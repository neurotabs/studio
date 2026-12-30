import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { roleInfo, type AgentProjectMeta } from '@shared/agents'
import { SOURCE_LABEL, type FinderDetail, type FinderResult } from '@shared/finder'
import type { Topic } from '@shared/finderTopics'
import type { Settings } from '@shared/types'
import { api, errText } from '../api'
import { AgentAvatar } from '../components/AgentAvatar'
import { IClose, IExternal, ISearch } from '../components/Icons'

interface Props {
  settings: Settings
  /** Words carried over from the chat box. */
  query: string
  setQuery: (q: string) => void
  projects: AgentProjectMeta[]
  /** Attach the downloaded file to a project (null: a new one with Lamda) and open it. */
  onUse: (path: string, projectId: string | null, title: string) => Promise<void>
}

/** One bubble per subject, with the words searched when it is pressed. */
const GROUPS: [Topic, string][] = [
  ['Health', 'disease cancer heart'],
  ['Biology', 'gene protein species'],
  ['Finance', 'credit bank loan'],
  ['Business', 'customer sales churn'],
  ['Society', 'census school crime'],
  ['Science', 'energy weather air']
]

const bytes = (n?: number): string => (n === undefined ? 'size not stated' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const shape = (r: FinderResult): string => (r.rows === undefined && r.cols === undefined ? 'Size not stated' : `${r.rows?.toLocaleString() ?? '?'} rows × ${r.cols?.toLocaleString() ?? '?'} columns`)

export function FinderView({ settings, query, setQuery, projects, onUse }: Props): JSX.Element {
  const [only, setOnly] = useState<Topic | null>(null)
  const [results, setResults] = useState<FinderResult[] | null>(null)
  const [failed, setFailed] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<FinderResult | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  useEffect(() => {
    api.downloadFolder().then(setFolder).catch(() => {})
  }, [])
  const saveRow = <SaveTo folder={folder} setFolder={setFolder} />
  const run = useRef(0)
  const strict = settings.privacyMode === 'strict'

  // Grouped by topic, in the order each topic first appears (so the best match stays on top); places to search come last.
  const shown = only ? results?.filter((r) => r.topic === only) : results
  const groups = [...new Set(shown?.map((r) => r.topic))]
    .sort((a, b) => Number(a === 'Places to search') - Number(b === 'Places to search'))
    .map((t) => [t, shown!.filter((r) => r.topic === t)] as const)

  const search = async (q: string, topic: Topic | null = null): Promise<void> => {
    setOnly(topic)
    const mine = ++run.current
    setBusy(true)
    setError('')
    try {
      const r = await api.searchDatasets(q)
      if (mine !== run.current) return
      setResults(r.results)
      setFailed(r.failed)
    } catch (e) {
      if (mine === run.current) setError(errText(e))
    } finally {
      if (mine === run.current) setBusy(false)
    }
  }

  // Arriving with words from the chat box searches at once; otherwise show the hand-picked list.
  useEffect(() => {
    if (!strict) void search(query)
  }, [strict])

  return (
    <div className="page fd">
      <div className="page-head">
        <div>
          <h1>Find datasets</h1>
          <p className="muted">Search public datasets and start on one with Lamda. Only your search words leave this computer.</p>
        </div>
      </div>
      {strict ? (
        <div className="fd-note">Strict privacy mode is on, so the finder does not use the internet. Switch to Standard in Settings, Privacy.</div>
      ) : (
        <>
          <form
            className="fd-search"
            onSubmit={(e) => {
              e.preventDefault()
              void search(query)
            }}
          >
            <ISearch size={15} />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Describe the data you need, for example: diabetes with age and BMI" />
            <button className="btn primary sm" disabled={busy}>
              {busy ? 'Searching…' : 'Search'}
            </button>
          </form>
          <div className="fd-chips">
            <button
              className={`btn sm ${only ? '' : 'on'}`}
              onClick={() => {
                setQuery('')
                void search('')
              }}
            >
              All
            </button>
            {GROUPS.map(([topic, words]) => (
              <button
                key={topic}
                className={`btn sm ${only === topic ? 'on' : ''}`}
                aria-pressed={only === topic}
                onClick={() => {
                  setQuery('')
                  void search(words, topic)
                }}
              >
                <i className={`fd-dot fd-topic t-${topic.toLowerCase()}`} />
                {topic}
              </button>
            ))}
          </div>
          {error && <div className="fd-note bad">{error}</div>}
          {failed.length > 0 && <div className="fd-note">Could not reach: {failed.join(', ')}. Results from the other sources are shown.</div>}
          {shown && !busy && shown.length === 0 && <div className="fd-note">Nothing matched. Try fewer or more general words.</div>}
          {groups.map(([topic, list]) => (
          <section key={topic}>
          <h2 className="fd-group">
            {topic} <span>{list.length}</span>
          </h2>
          <div className={`fd-list ${busy ? 'busy' : ''}`}>
            {list.map((r) => (
              <button key={r.key} className="fd-card" onClick={() => setOpen(r)}>
                <span className="fd-top">
                  <span className="fd-src">{SOURCE_LABEL[r.source]}</span>
                  {r.topic !== 'Places to search' && <span className={`fd-tag fd-topic t-${r.topic.toLowerCase()}`}>{r.topic}</span>}
                  {r.access === 'link' && <span className="fd-tag">Link only</span>}
                  {r.sensitive && <span className="fd-tag warn">Sensitive data</span>}
                </span>
                <span className="fd-title">{r.title}</span>
                {r.summary && <span className="fd-sum">{r.summary}</span>}
                <span className="fd-meta">
                  <span>{r.trust}</span>
                  {(r.rows !== undefined || r.cols !== undefined) && <span>{shape(r)}</span>}
                  <span>Licence: {r.licence ?? 'see details'}</span>
                </span>
              </button>
            ))}
          </div>
          </section>
          ))}
        </>
      )}
      {open && <Details key={open.key} result={open} projects={projects} saveRow={saveRow} close={() => setOpen(null)} onUse={onUse} />}
    </div>
  )
}

function SaveTo({ folder, setFolder, disabled }: { folder: string | null; setFolder: (f: string | null) => void; disabled?: boolean }): JSX.Element {
  return (
    <div className="fd-save">
      <span>Save to</span>
      <span className="fd-path" title={folder ?? 'Inside NeuroTabs Studio'}>
        {folder ?? "The app's datasets folder"}
      </span>
      <button type="button" className="btn sm" disabled={disabled} onClick={() => api.pickDownloadFolder().then(setFolder)}>
        Choose folder…
      </button>
      {folder && (
        <button type="button" className="btn sm ghost" disabled={disabled} onClick={() => api.useDefaultDownloadFolder().then(() => setFolder(null))}>
          Use default
        </button>
      )}
    </div>
  )
}

/** Where the file goes: a new project, or an existing one found by name. */
function ProjectPick({ projects, value, onChange, disabled }: { projects: AgentProjectMeta[]; value: string; onChange: (id: string) => void; disabled: boolean }): JSX.Element {
  const [q, setQ] = useState('')
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = projects.filter((p) => words.every((w) => `${p.name} ${p.look.name}`.toLowerCase().includes(w)))
  const chosen = projects.find((p) => p.id === value)
  const row = (id: string, label: string, sub?: string): JSX.Element => (
    <button key={id || 'new'} type="button" role="option" aria-selected={value === id} className={value === id ? 'on' : ''} disabled={disabled} onClick={() => onChange(id)}>
      <span>{label}</span>
      {sub && <em>{sub}</em>}
    </button>
  )
  return (
    <div className="fd-proj">
      <div className="fd-proj-head">
        <span>Project</span>
        <label className="fd-proj-search">
          <ISearch size={12} />
          <input value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled} placeholder={`Search ${projects.length} project${projects.length === 1 ? '' : 's'}`} />
        </label>
      </div>
      <div className="fd-proj-list" role="listbox" aria-label="Project">
        {row('', 'New project with Lamda')}
        {/* The chosen project stays in view while searching for another. */}
        {chosen && !found.includes(chosen) && row(chosen.id, chosen.name, chosen.look.name)}
        {found.map((p) => row(p.id, p.name, p.look.name))}
        {q && !found.length && <span className="fd-proj-none">No project matches "{q}".</span>}
      </div>
      {value && <span className="fd-proj-note">If Lamda is not in this project yet, they join it.</span>}
    </div>
  )
}

function Details({ result, projects, saveRow, close, onUse }: { saveRow: JSX.Element; result: FinderResult; projects: AgentProjectMeta[]; close: () => void; onUse: Props['onUse'] }): JSX.Element {
  const [d, setD] = useState<FinderDetail | null>(null)
  const [error, setError] = useState('')
  const [file, setFile] = useState('')
  const [target, setTarget] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total?: number } | null>(null)
  const link = result.access === 'link'
  const busy = progress !== null
  const [parquetOk, setParquetOk] = useState(true)
  const [installing, setInstalling] = useState(false)
  const isParquet = /\.(parquet|pq)$/i.test(file)
  const needsReader = isParquet && !parquetOk

  useEffect(() => {
    if (isParquet) api.parquetReady().then(setParquetOk).catch(() => {})
  }, [isParquet])

  const installReader = async (): Promise<void> => {
    setError('')
    setInstalling(true)
    try {
      const ok = await api.installPackages(['pyarrow'])
      const ready = await api.parquetReady()
      setParquetOk(ready)
      if (!ok || !ready) setError('PyArrow could not be installed. Check your internet connection, or install it with: pip install pyarrow')
    } catch (e) {
      setError(errText(e))
    } finally {
      setInstalling(false)
    }
  }

  useEffect(() => {
    if (link) return
    api
      .datasetDetails(result.key)
      .then((x) => {
        setD(x)
        setFile(x.files[0]?.name ?? '')
      })
      .catch((e) => setError(errText(e)))
  }, [result.key, link])
  useEffect(() => api.onDownloadProgress(setProgress), [])

  const info: FinderResult = d ?? result
  const canUse = !!d && d.access === 'download' && !!file && (!!d.licence || agreed) && !needsReader

  const use = async (): Promise<void> => {
    setError('')
    setProgress({ done: 0 })
    try {
      const got = await api.downloadDataset(result.key, file)
      try {
        await onUse(got.path, target || null, info.title)
      } catch (e) {
        throw new Error(`Saved to ${got.path}, but it could not be opened: ${errText(e)}`)
      }
    } catch (e) {
      setError(errText(e))
      setProgress(null)
    }
  }
  const dismiss = (): void => {
    if (busy) void api.cancelDownload()
    close()
  }

  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="modal fd-modal" role="dialog" aria-label={info.title}>
        <div className="fd-modal-head">
          <div>
            <span className="fd-src">{SOURCE_LABEL[info.source]}</span> <span className={`fd-tag fd-topic t-${info.topic.toLowerCase()}`}>{info.topic}</span>
            <h3>{info.title}</h3>
          </div>
          <button className="icon-btn" onClick={dismiss} title="Close">
            <IClose size={14} />
          </button>
        </div>
        {d && d.access === 'download' && (
          <div className="fd-use">
            <label>
              File
              <select value={file} onChange={(e) => setFile(e.target.value)} disabled={busy}>
                {d.files.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name} ({bytes(f.size)})
                  </option>
                ))}
              </select>
            </label>
            <ProjectPick projects={projects} value={target} onChange={setTarget} disabled={busy} />
            {saveRow}
            {needsReader && (
              <div className="fd-note fd-need">
                <span>This is a Parquet file, and Python needs the PyArrow package to read it. Installing it restarts the analysis kernel.</span>
                <button type="button" className="btn sm" disabled={installing} onClick={() => void installReader()}>
                  {installing ? 'Installing…' : 'Install PyArrow'}
                </button>
              </div>
            )}
            {!d.licence && (
              <label className="fd-agree">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                No licence is stated. I have checked that I may use this data.
              </label>
            )}
          </div>
        )}
        {info.summary && <p className="fd-long">{info.summary}</p>}
        <dl className="fd-facts">
          <dt>Trust</dt>
          <dd>{info.trust}</dd>
          <dt>Licence</dt>
          <dd>{info.licence ?? 'Not stated by the source. Check the page before using it.'}</dd>
          <dt>Size</dt>
          <dd>{shape(info)}</dd>
          {d?.target && (
            <>
              <dt>Label column</dt>
              <dd>{d.target}</dd>
            </>
          )}
          {info.how && (
            <>
              <dt>Access</dt>
              <dd>{info.how}</dd>
            </>
          )}
        </dl>
        {info.sensitive && <div className="fd-note">This looks like health or personal data. Check on the source page that it is de-identified and that your use is allowed.</div>}
        {!link && !d && !error && <p className="muted">Reading the details…</p>}
        {d && d.columns.length > 0 && (
          <div className="fd-cols">
            {d.columns.map((c, i) => (
              <span key={i}>
                {c.name}
                <em>{c.type}</em>
              </span>
            ))}
          </div>
        )}
        {busy && (
          <div className="fd-progress">
            <div className="fd-bar">
              <i style={{ width: progress?.total ? `${Math.min(100, (progress.done / progress.total) * 100)}%` : '35%' }} />
            </div>
            <span>{progress?.done ? `Downloading ${bytes(progress.done)}${progress.total ? ` of ${bytes(progress.total)}` : ''}` : 'Starting the download…'}</span>
          </div>
        )}
        {error && <div className="fd-note bad">{error}</div>}
        <div className="fd-actions">
          <button className="btn" onClick={() => api.openExternal(info.link)}>
            <IExternal size={13} /> Open the page
          </button>
          <span className="grow" />
          {busy ? (
            <button className="btn" onClick={() => void api.cancelDownload()}>
              Cancel download
            </button>
          ) : (
            d?.access === 'download' && (
              <button className="btn primary" disabled={!canUse} onClick={() => void use()}>
                <span className="fd-ava">
                  <AgentAvatar role="scientist" color={roleInfo('scientist').color} size={22} />
                </span>
                Use with Lamda
              </button>
            )
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
