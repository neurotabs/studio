import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FOLDER_PREFIX, isFolderKey } from '../scope'
import { DASH_CSS, dashVarStyle, dateLabel, exportLines, GAP_PX, newDashboard, newPanel, PALETTES, ROW_PX, typeInfo, canRefresh } from '@shared/dashPage'
import { AGENT_COLORS, ROLES, lookTitle, roleInfo, type AgentModel, type AgentRole, type SavedAgent } from '@shared/agents'
import { AgentAvatar } from '../components/AgentAvatar'
import type { DashSuggestResult, Dashboard, DashboardMeta, DashFormat, DatasetProfile, Panel, PanelSpec, PanelType } from '@shared/types'
import { GENERATED_BANNER } from '@shared/types'
import { api, errText } from '../api'
import { IClose, ICopy, IEdit, IEye, IGrip, IPalette, IPlus, IRefresh, IShare, ISpark, ITrash } from '../components/Icons'
import { PanelBuilder } from '../components/PanelBuilder'
import { PanelBody, useChartTips } from '../components/PanelView'

interface Props {
  datasets: DatasetProfile[]
  activeDs: string | null
  setActiveDs: (key: string) => void
  notify: (t: string) => void
  goData: () => void
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** A first dashboard from one table, with no AI model needed: counts, a few averages, distributions and a summary. */
async function starterPanels(p: DatasetProfile): Promise<Panel[]> {
  const ok = p.columns.filter((c) => !c.piiFlags.length && c.unique > 1)
  const numeric = ok.filter((c) => c.kind === 'numeric' && c.unique > 12)
  const cats = ok.filter((c) => c.kind === 'categorical' && c.unique <= 12)
  const outcome = p.outcomes[0]
  const group = p.groups[0] ?? cats[0]?.name
  const dateCol = ok.find((c) => c.kind === 'datetime')
  const plan: { type: PanelType; spec: PanelSpec; w?: number; h?: number }[] = [{ type: 'number', spec: { table: p.name, agg: 'count' } }]
  if (outcome) plan.push({ type: 'number', spec: { table: p.name, agg: 'pct', y: outcome } })
  if (numeric[0]) plan.push({ type: 'number', spec: { table: p.name, agg: 'mean', y: numeric[0].name } })
  if (numeric[1]) plan.push({ type: 'number', spec: { table: p.name, agg: 'median', y: numeric[1].name } })
  if (dateCol) plan.push({ type: 'area', spec: { table: p.name, x: dateCol.name, agg: 'count' }, w: 8 })
  if (group) plan.push({ type: 'bar', spec: { table: p.name, x: group, agg: 'count' } })
  if (numeric[0]) plan.push({ type: 'hist', spec: { table: p.name, x: numeric[0].name } })
  if (outcome && group && group !== outcome) plan.push({ type: 'hbar', spec: { table: p.name, x: group, y: outcome, agg: 'pct' } })
  const donutCol = cats.find((c) => c.name !== group) ?? cats[0]
  if (donutCol) plan.push({ type: 'donut', spec: { table: p.name, x: donutCol.name }, w: 4 })
  if (numeric[1] && numeric[2]) plan.push({ type: 'heat', spec: { table: p.name, x: numeric[1].name, y: numeric[2].name } })
  plan.push({ type: 'table', spec: { table: p.name, by: group && group !== outcome ? group : undefined, cols: numeric.slice(0, 3).map((c) => c.name).concat(outcome ? [outcome] : []) } })
  // All panels are asked for at once instead of one after another.
  const results = await Promise.all(plan.map((s) => api.computePanel(s.type, s.spec).catch(() => null)))
  const out: Panel[] = []
  results.forEach((r, i) => {
    const s = plan[i]
    if (r) out.push(newPanel(s.type, r.data, r.title, { subtitle: r.subtitle, spec: s.spec, color: out.length % 3, ...(s.w ? { w: s.w } : {}), ...(s.h ? { h: s.h } : {}) }))
  })
  return out
}

/** The dashboard styles (shared with the exported page) are added to the app once. */
function useDashStyles(): void {
  useEffect(() => {
    if (document.getElementById('nt-dash-css')) return
    const el = document.createElement('style')
    el.id = 'nt-dash-css'
    el.textContent = DASH_CSS
    document.head.appendChild(el)
  }, [])
}

/** The theme the app is showing now ('system' is already resolved on <html data-theme>). */
export const appTheme = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')

export function DashboardsView({ datasets: all, activeDs, setActiveDs, notify, goData }: Props): JSX.Element {
  useDashStyles()
  // The table that is active in the sidebar (or the first table of the active folder) comes first, so every default follows it.
  const datasets = useMemo(() => {
    const inScope = (d: DatasetProfile): boolean => (activeDs ? (isFolderKey(activeDs) ? d.folder === activeDs.slice(FOLDER_PREFIX.length) : d.name === activeDs) : false)
    return [...all.filter(inScope), ...all.filter((d) => !inScope(d))]
  }, [all, activeDs])
  const [list, setList] = useState<DashboardMeta[] | null>(null)
  const [open, setOpen] = useState<Dashboard | null>(null)
  // An in-app question instead of window.confirm: the system dialog leaves text boxes unable to take typing in Electron on Windows.
  const [delAsk, setDelAsk] = useState<DashboardMeta | null>(null)

  const reload = useCallback(() => api.listDashboards().then(setList), [])
  useEffect(() => {
    reload()
  }, [reload])

  const create = async (): Promise<void> => {
    const d = await api.saveDashboard(newDashboard('Untitled dashboard', appTheme()))
    setOpen(d)
  }
  const openId = async (id: string): Promise<void> => {
    const d = await api.getDashboard(id)
    if (d) setOpen(d)
  }

  if (open) {
    return (
      <Editor
        initial={open}
        datasets={datasets}
        onPick={setActiveDs}
        notify={notify}
        goData={goData}
        onBack={() => {
          setOpen(null)
          reload()
        }}
      />
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Dashboards</h1>
          <p className="muted">
            Collect the numbers and charts you care about on one page that you arrange yourself, then export it as a web page, PDF or image. A dashboard keeps only summaries (counts, averages, charts), never rows, and
            groups under 5 are hidden.
          </p>
        </div>
        <button className="primary" onClick={create}>
          <IPlus size={14} /> New dashboard
        </button>
      </div>
      {list && list.length === 0 && (
        <div className="dl-empty">
          <div className="dl-art">
            <span style={{ height: 34 }} />
            <span style={{ height: 58 }} />
            <span style={{ height: 24 }} />
            <span style={{ height: 70 }} />
          </div>
          <h2>Build your first dashboard</h2>
          <p className="muted">Start from a table in a click, ask the AI to propose panels, or add charts one by one. You can also pin any chart from an analysis.</p>
          <button className="primary" onClick={create}>
            <IPlus size={14} /> New dashboard
          </button>
        </div>
      )}
      <div className="dl-grid">
        {list?.map((d) => (
          <div key={d.id} className="dl-card" onClick={() => openId(d.id)}>
            <div className={`dl-thumb ${d.theme}`} style={{ ['--a' as string]: PALETTES.find((p) => p.id === d.palette)?.colors[0], ['--b' as string]: PALETTES.find((p) => p.id === d.palette)?.colors[1], ['--c' as string]: PALETTES.find((p) => p.id === d.palette)?.colors[2] }}>
              <i style={{ height: '34%' }} />
              <i style={{ height: '62%' }} />
              <i style={{ height: '46%' }} />
              <i style={{ height: '80%' }} />
              <i style={{ height: '56%' }} />
            </div>
            <div className="dl-title">{d.title || 'Untitled dashboard'}</div>
            <div className="muted small">
              {d.panels} panel{d.panels === 1 ? '' : 's'} · {dateLabel(d.updatedAt)}
            </div>
            <button
              className="icon-btn dl-del"
              title="Delete dashboard"
              onClick={(e) => {
                e.stopPropagation()
                setDelAsk(d)
              }}
            >
              <ITrash size={14} />
            </button>
          </div>
        ))}
      </div>
      {delAsk &&
        createPortal(
        <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setDelAsk(null)}>
          <div className="modal" style={{ padding: '22px 24px', width: 'min(420px, 92vw)' }}>
            <div className="modal-title">Delete “{delAsk.title || 'Untitled dashboard'}”?</div>
            <p className="muted">This cannot be undone. Your tables are not touched.</p>
            <div className="row end">
              <button onClick={() => setDelAsk(null)}>Cancel</button>
              <button className="primary" onClick={async () => { const id = delAsk.id; setDelAsk(null); setList(await api.deleteDashboard(id)) }}>
                Delete dashboard
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ editor

function Editor({ initial, datasets: openTables, onPick, notify, goData, onBack }: { initial: Dashboard; datasets: DatasetProfile[]; onPick: (table: string) => void; notify: (t: string) => void; goData: () => void; onBack: () => void }): JSX.Element {
  const [dash, setDash] = useState<Dashboard>(initial)
  const [edit, setEdit] = useState(true)
  const [builder, setBuilder] = useState<{ panel?: Panel } | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [styleOpen, setStyleOpen] = useState(false)
  const [status, setStatus] = useState<'saved' | 'saving'>('saved')
  const [busy, setBusy] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [gripId, setGripId] = useState<string | null>(null)
  const latest = useRef(dash)
  const pending = useRef(false)
  const timer = useRef<number>()
  const gridRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  useChartTips(rootRef)

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    if (!pending.current) return
    pending.current = false
    await api.saveDashboard(latest.current)
    setStatus('saved')
  }, [])
  const change = useCallback(
    (fn: (d: Dashboard) => Dashboard) => {
      setDash((d) => {
        const n = fn(d)
        latest.current = n
        return n
      })
      pending.current = true
      setStatus('saving')
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 450)
    },
    [flush]
  )
  useEffect(() => () => void flush(), [flush])

  const setPanel = (id: string, fn: (p: Panel) => Panel): void => change((d) => ({ ...d, panels: d.panels.map((p) => (p.id === id ? fn(p) : p)) }))
  const addPanels = (ps: Panel[]): void => change((d) => ({ ...d, panels: [...d.panels, ...ps] }))
  // "Ask agent" runs in the background: close the window and keep working, you get a notice when it finishes.
  const [job, setJob] = useState<AskJob | null>(null)
  const runAsk = async (table: string, request: string, who: { role: AgentRole; name: string; model?: AgentModel }): Promise<void> => {
    setJob({ busy: true, startedAt: Date.now(), draft: null, error: null, name: who.name })
    try {
      const r = await api.suggestPanels(table, request, who, dash.panels.map((p) => p.title).filter(Boolean))
      setJob((j) => ({ busy: false, startedAt: j?.startedAt ?? Date.now(), endedAt: Date.now(), draft: r, error: null, name: r.agent.name }))
      notify(`${r.agent.name} finished: ${r.panels.length} new panel${r.panels.length === 1 ? '' : 's'}${r.remove.length ? ` and ${r.remove.length} to remove` : ''} ready to review. Open "Review proposal".`)
    } catch (e) {
      setJob((j) => ({ busy: false, startedAt: j?.startedAt ?? Date.now(), endedAt: Date.now(), draft: null, error: errText(e), name: who.name }))
      notify(`${who.name} could not finish: ${errText(e)}`)
    }
  }
  const applyAgent = (ps: Panel[], remove: string[]): void => {
    change((d) => ({ ...d, panels: [...d.panels.filter((p) => !remove.includes(p.title)), ...ps] }))
    const who = job?.draft?.agent.name ?? job?.name ?? 'The agent'
    notify(`${who} finished building the dashboard: ${ps.length} panel${ps.length === 1 ? '' : 's'} added${remove.length ? `, ${remove.length} removed` : ''}.`)
  }

  const refresh = async (): Promise<void> => {
    setBusy('Refreshing')
    try {
      await flush()
      const r = await api.refreshDashboard(latest.current)
      latest.current = r.dashboard
      setDash(r.dashboard)
      notify(r.failed.length ? `Refreshed ${r.refreshed} panel${r.refreshed === 1 ? '' : 's'}. ${r.failed[0]}${r.failed.length > 1 ? ` (+${r.failed.length - 1} more)` : ''}` : `Refreshed ${r.refreshed} panel${r.refreshed === 1 ? '' : 's'} from your open tables.`)
    } catch (e) {
      notify(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const starter = async (p: DatasetProfile): Promise<void> => {
    setBusy('Building')
    try {
      const ps = await starterPanels(p)
      if (!ps.length) notify('Could not build panels from this table.')
      else change((d) => ({ ...d, title: d.title === 'Untitled dashboard' ? `${p.name} overview` : d.title, panels: [...d.panels, ...ps] }))
    } finally {
      setBusy(null)
    }
  }

  const onResizeStart = (e: React.PointerEvent<HTMLDivElement>, p: Panel): void => {
    e.preventDefault()
    e.stopPropagation()
    const grid = gridRef.current
    if (!grid) return
    const cs = getComputedStyle(grid)
    const inner = grid.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    const colStep = (inner + GAP_PX) / 12
    const rowStep = ROW_PX + GAP_PX
    const sx = e.clientX, sy = e.clientY, w0 = p.w, h0 = p.h
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent): void => {
      const w = clamp(Math.round(w0 + (ev.clientX - sx) / colStep), 2, 12)
      const h = clamp(Math.round(h0 + (ev.clientY - sy) / rowStep), 2, 10)
      setPanel(p.id, (q) => (q.w === w && q.h === h ? q : { ...q, w, h }))
    }
    const up = (): void => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }

  const drop = (targetId: string): void => {
    if (!dragId || dragId === targetId) return
    change((d) => {
      const from = d.panels.findIndex((p) => p.id === dragId)
      const to = d.panels.findIndex((p) => p.id === targetId)
      if (from < 0 || to < 0) return d
      const next = [...d.panels]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return { ...d, panels: next }
    })
  }

  const refreshable = dash.panels.some(canRefresh)
  // New panels default to the table this dashboard was built from (its most recent linked panel), then to the active table.
  const datasets = useMemo(() => {
    const names = new Set(openTables.map((d) => d.name))
    const linked = [...dash.panels].reverse().map((p) => p.spec?.table).find((t): t is string => Boolean(t) && names.has(t as string))
    return linked ? [...openTables.filter((d) => d.name === linked), ...openTables.filter((d) => d.name !== linked)] : openTables
  }, [dash.panels, openTables])
  const vars = useMemo(() => dashVarStyle(dash) as React.CSSProperties, [dash.palette]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="dview">
      <div className="dbar">
        <button className="ghost" onClick={async () => { await flush(); onBack() }}>
          ← Dashboards
        </button>
        <span className="muted small dsave">{status === 'saving' ? 'Saving…' : 'Saved'}</span>
        <span className="grow" />
        <div className="popwrap">
          <button className={styleOpen ? 'on' : ''} onClick={() => setStyleOpen((v) => !v)} title="Theme and colours">
            <IPalette size={14} /> Style
          </button>
          {styleOpen && (
            <div className="pop" onMouseLeave={() => setStyleOpen(false)}>
              <div className="pop-label">Theme</div>
              <div className="seg2">
                {(['dark', 'light'] as const).map((t) => (
                  <button key={t} className={dash.theme === t ? 'on' : ''} onClick={() => change((d) => ({ ...d, theme: t }))}>
                    {t === 'dark' ? 'Dark' : 'Light'}
                  </button>
                ))}
              </div>
              <div className="pop-label">Colours</div>
              <div className="swatches">
                {PALETTES.map((p) => (
                  <button key={p.id} className={`swatch ${dash.palette === p.id ? 'on' : ''}`} title={p.name} onClick={() => change((d) => ({ ...d, palette: p.id }))}>
                    {p.colors.slice(0, 4).map((c) => (
                      <i key={c} style={{ background: c }} />
                    ))}
                  </button>
                ))}
              </div>
              <label className="pop-check">
                <input type="checkbox" checked={Boolean(dash.generated)} onChange={(e) => change((d) => ({ ...d, generated: e.target.checked }))} />
                <span>Show the "model-generated" banner (for synthetic data)</span>
              </label>
            </div>
          )}
        </div>
        <button onClick={() => setBuilder({})}>
          <IPlus size={14} /> Add panel
        </button>
        <button className={job?.busy ? 'ask-busy' : job?.draft ? 'ask-ready' : ''} onClick={() => setAiOpen(true)} title={job?.busy ? `${job.name} is working. Click to see the progress.` : job?.draft ? 'A proposal is ready to review' : 'Ask an agent to build or change panels'}>
          <ISpark size={14} /> {job?.busy ? `${job.name} is working…` : job?.draft ? 'Review proposal' : 'Ask agent'}
        </button>
        <button onClick={refresh} disabled={!refreshable || busy !== null} title={refreshable ? 'Recompute panels from the open tables' : 'No panel is linked to a table'}>
          <IRefresh size={14} /> Refresh
        </button>
        <button className={!edit ? 'on' : ''} onClick={() => setEdit((v) => !v)} title="Hide the editing controls">
          <IEye size={14} /> {edit ? 'Preview' : 'Edit'}
        </button>
        <button className="primary" onClick={() => setExportOpen(true)} disabled={!dash.panels.length}>
          <IShare size={14} /> Export
        </button>
      </div>

      <div className="dscroll">
        <div ref={rootRef} className={`dash in-app ${dash.theme === 'dark' ? 'dk' : 'lt'} ${edit ? 'editing' : ''}`} style={vars}>
          <header className="dh">
            <input className="dh-title" value={dash.title} placeholder="Untitled dashboard" onChange={(e) => change((d) => ({ ...d, title: e.target.value }))} readOnly={!edit} />
            <input className="dh-desc" value={dash.description ?? ''} placeholder={edit ? 'Add a description' : ''} onChange={(e) => change((d) => ({ ...d, description: e.target.value }))} readOnly={!edit} />
          </header>
          {dash.generated && <div className="banner">{GENERATED_BANNER}</div>}

          <main className="grid" ref={gridRef}>
            {dash.panels.map((p, i) => (
              <section
                key={p.id}
                className={`card t-${p.type} ${dragId === p.id ? 'dragging' : ''} ${overId === p.id && dragId !== p.id ? 'over' : ''}`}
                style={{ gridColumn: `span ${p.w}`, gridRow: `span ${p.h}`, ['--n' as string]: Math.min(i, 8) }}
                draggable={edit && gripId === p.id}
                onDragStart={(e) => {
                  setDragId(p.id)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', p.id)
                }}
                onDragOver={(e) => {
                  if (!dragId) return
                  e.preventDefault()
                  if (overId !== p.id) setOverId(p.id)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  drop(p.id)
                }}
                onDragEnd={() => {
                  setDragId(null)
                  setOverId(null)
                  setGripId(null)
                }}
              >
                {edit && (
                  <div className="pc-tools">
                    <span className="pc-grip" title="Drag to move" onMouseDown={() => setGripId(p.id)} onMouseUp={() => setGripId(null)}>
                      <IGrip size={14} />
                    </span>
                    <span className="grow" />
                    <button title="Edit" onClick={() => setBuilder({ panel: p })}>
                      <IEdit size={13} />
                    </button>
                    <button title="Duplicate" onClick={() => change((d) => ({ ...d, panels: d.panels.flatMap((q) => (q.id === p.id ? [q, { ...q, id: `p-${Math.random().toString(36).slice(2, 10)}` }] : [q])) }))}>
                      <ICopy size={13} />
                    </button>
                    <button title={p.w === 12 ? 'Half width' : 'Full width'} onClick={() => setPanel(p.id, (q) => ({ ...q, w: q.w === 12 ? 6 : 12 }))}>
                      {p.w === 12 ? '½' : '⇔'}
                    </button>
                    <button title="Remove" onClick={() => change((d) => ({ ...d, panels: d.panels.filter((q) => q.id !== p.id) }))}>
                      <IClose size={13} />
                    </button>
                  </div>
                )}
                {!(p.type === 'text' && !p.title) && (
                  <div className="ch">
                    <h3>{p.title || typeInfo(p.type).label}</h3>
                    {p.subtitle && <p>{p.subtitle}</p>}
                  </div>
                )}
                <PanelBody panel={p} uid={p.id} />
                {p.data.kind === 'series' && p.data.note && <div className="pnote">{p.data.note}</div>}
                {edit && <div className="pc-resize" title="Drag to resize" onPointerDown={(e) => onResizeStart(e, p)} />}
              </section>
            ))}
            {!dash.panels.length && (
              <div className="d-empty" style={{ gridColumn: 'span 12', gridRow: 'span 4' }}>
                <h3>An empty page</h3>
                <p>Add panels one by one, or start from a table.</p>
                <div className="row center wrap">
                  {datasets.slice(0, 3).map((p) => (
                    <button key={p.name} className="primary" disabled={busy !== null} onClick={() => { onPick(p.name); starter(p) }}>
                      <ISpark size={14} /> {busy === 'Building' ? 'Building…' : `Start from ${p.name}`}
                    </button>
                  ))}
                  {!datasets.length && <button onClick={goData}>Open a table in Data</button>}
                  <button onClick={() => setBuilder({})}>
                    <IPlus size={14} /> Add a panel
                  </button>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {builder && (
        <PanelBuilder
          datasets={datasets}
          onPick={onPick}
          dash={dash}
          initial={builder.panel}
          nextColor={dash.panels.length}
          onClose={() => setBuilder(null)}
          onSave={(p) => {
            if (builder.panel) setPanel(p.id, () => p)
            else addPanels([p])
            setBuilder(null)
          }}
        />
      )}
      {aiOpen && <AskAi datasets={datasets} job={job} onRun={runAsk} onDiscard={() => setJob(null)} onPick={onPick} onClose={() => setAiOpen(false)} onAdd={applyAgent} goData={goData} />}
      {exportOpen && (
        <ExportDialog
          dash={dash}
          onClose={() => setExportOpen(false)}
          notify={notify}
          beforeExport={flush}
        />
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ ask the AI

// ------------------------------------------------------------------------------------------------ ask the agent

type AskJob = { busy: boolean; startedAt: number; endedAt?: number; draft: DashSuggestResult | null; error: string | null; name: string }

/** A bar that fills while the agent works (the time is not known, so it slows down as it nears the end) and completes when it finishes. */
function WorkBar({ job }: { job: AskJob }): JSX.Element {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!job.busy) return
    const t = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [job.busy])
  const sec = Math.max(0, ((job.busy ? now : job.endedAt ?? now) - job.startedAt) / 1000)
  const pct = job.busy ? Math.min(92, Math.round(92 * (1 - Math.exp(-sec / 12)))) : 100
  const stage = sec < 2 ? 'Reading the column names and summaries' : sec < 8 ? `Asking ${job.name} to design panels` : 'Building the panels from computed results'
  return (
    <div className="ask-prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="ask-prog-bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="ask-prog-text">
        <span>{job.busy ? stage : 'Finished'}</span>
        <span className="muted small">
          {pct}% · {Math.floor(sec)} s
        </span>
      </div>
    </div>
  )
}

/** "Ask agent": an agent proposes panels (and removals) as a preview. Nothing changes until the user approves. */
function AskAi({ datasets, job, onRun, onDiscard, onPick, onClose, onAdd, goData }: { datasets: DatasetProfile[]; job: AskJob | null; onRun: (table: string, request: string, who: { role: AgentRole; name: string; model?: AgentModel }) => void; onDiscard: () => void; onPick: (table: string) => void; onClose: () => void; onAdd: (p: Panel[], remove: string[]) => void; goData: () => void }): JSX.Element {
  const [table, setTable] = useState(datasets[0]?.name ?? '')
  const [request, setRequest] = useState('')
  const [library, setLibrary] = useState<SavedAgent[]>([])
  const [pick, setPick] = useState('analyst')
  const [drop, setDrop] = useState<Set<string>>(new Set())
  const draft = job?.draft ?? null
  useEffect(() => {
    api.agentLibrary().then(setLibrary).catch(() => {})
  }, [])
  useEffect(() => {
    if (draft) setDrop(new Set(draft.remove))
  }, [draft])
  const who = ((): { role: AgentRole; name: string; model?: AgentModel } => {
    const s = library.find((x) => x.id === pick)
    if (s) return { role: s.look.role, name: s.look.name, model: s.look.model }
    const r = roleInfo(pick as AgentRole)
    return { role: r.role, name: r.defaultName }
  })()
  const col = AGENT_COLORS[roleInfo(who.role).color]?.main
  const busy = Boolean(job?.busy)
  const error = job?.error ?? null

  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal sm" style={{ ['--ag' as string]: col }}>
        <div className="modal-head">
          <div className="modal-title row" style={{ gap: 8 }}>
            <AgentAvatar role={draft ? (draft.agent.role as AgentRole) : who.role} color={roleInfo(who.role).color} size={28} state={busy ? 'thinking' : draft ? 'done' : 'idle'} />
            Ask {draft ? draft.agent.name : busy && job ? job.name : who.name}
          </div>
          <button className="icon-btn" onClick={onClose}>
            <IClose size={15} />
          </button>
        </div>
        <div className="modal-scroll">
          {!datasets.length ? (
            <>
              <p className="muted">Open a table first. The agent sees its column names and summary statistics, never the rows.</p>
              <button onClick={() => { onClose(); goData() }}>Go to Data</button>
            </>
          ) : busy && job ? (
            <>
              <WorkBar job={job} />
              <p className="muted small">You can close this window. {job.name} keeps working and you will get a notice when the proposal is ready.</p>
              <div className="row">
                <button onClick={onClose}>Keep working in the background</button>
              </div>
            </>
          ) : draft ? (
            <>
              <WorkBar job={job!} />
              <p>
                {draft.agent.name} proposes {draft.panels.length ? `${draft.panels.length} new panel${draft.panels.length === 1 ? '' : 's'}` : 'no new panels'}
                {draft.remove.length ? ` and removing ${draft.remove.length}` : ''}. Nothing changes until you approve.
              </p>
              {draft.panels.length > 0 && (
                <ul className="ag-draft">
                  {draft.panels.map((p) => (
                    <li key={p.id}>
                      <b>{p.title}</b> <span className="muted small">{p.type}</span>
                    </li>
                  ))}
                </ul>
              )}
              {draft.remove.length > 0 && (
                <>
                  <div className="ag-sec-sm">Remove</div>
                  {draft.remove.map((t) => (
                    <label key={t} className="ag-check">
                      <input type="checkbox" checked={drop.has(t)} onChange={(e) => setDrop((s) => { const n = new Set(s); e.target.checked ? n.add(t) : n.delete(t); return n })} /> {t}
                    </label>
                  ))}
                </>
              )}
              <p className="muted small">{draft.sent}</p>
              {draft.skipped.length > 0 && (
                <ul className="muted small">
                  {draft.skipped.map((s) => (
                    <li key={s}>Skipped: {s}</li>
                  ))}
                </ul>
              )}
              <div className="row">
                <button className="primary" disabled={!draft.panels.length && !drop.size} onClick={() => (onAdd(draft.panels, [...drop]), onDiscard(), onClose())}>
                  Approve
                </button>
                <button onClick={onDiscard}>Change the request</button>
                <button onClick={() => (onDiscard(), onClose())}>Reject</button>
              </div>
            </>
          ) : (
            <>
              <label className="pb-field">
                <span>Agent</span>
                <select value={pick} onChange={(e) => setPick(e.target.value)}>
                  {library.length > 0 && (
                    <optgroup label="My agents">
                      {library.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.look.name} · {lookTitle(s.look)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Agents">
                    {ROLES.filter((r) => r.role !== 'custom').map((r) => (
                      <option key={r.role} value={r.role}>
                        {r.defaultName} · {r.title}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <label className="pb-field">
                <span>Table</span>
                <select value={table} onChange={(e) => { setTable(e.target.value); onPick(e.target.value) }}>
                  {datasets.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="pb-field">
                <span>What should the dashboard show or change?</span>
                <textarea autoFocus rows={4} value={request} onChange={(e) => setRequest(e.target.value)} placeholder="For example: add HbA1c by age group, or remove the smoking panels. Leave empty for an overview." />
              </label>
              <p className="muted small">The agent gets your request, the titles of the current panels, column names, types and summary statistics. Raw rows are never sent. Strict privacy mode allows local models only.</p>
              {error && <p className="pb-warn">{error}</p>}
              <div className="row">
                <button className="primary" disabled={busy || !table} onClick={() => onRun(table, request, who)}>
                  Propose changes
                </button>
                <button onClick={onClose}>Cancel</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// ------------------------------------------------------------------------------------------------ export

function ExportDialog({ dash, onClose, notify, beforeExport }: { dash: Dashboard; onClose: () => void; notify: (t: string) => void; beforeExport: () => Promise<void> }): JSX.Element {
  const lines = useMemo(() => exportLines(dash), [dash])
  const check = lines.some((l) => l.check)
  const [sure, setSure] = useState(!check)
  const [busy, setBusy] = useState<DashFormat | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const go = async (f: DashFormat): Promise<void> => {
    setBusy(f)
    setError(null)
    try {
      await beforeExport()
      const path = await api.exportDashboard(dash, f)
      if (path) {
        setDone(path)
        notify(`Exported ${f.toUpperCase()}: ${path}`)
      }
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal sm">
        <div className="modal-head">
          <div className="modal-title">Export "{dash.title || 'Untitled dashboard'}"</div>
          <button className="icon-btn" onClick={onClose}>
            <IClose size={15} />
          </button>
        </div>
        <div className="modal-scroll">
          <p className="muted small">This is exactly what the file will contain. Nothing is uploaded: the file is saved on this computer, and you decide who gets it.</p>
          <ul className="ex-list">
            {lines.map((l, i) => (
              <li key={i} className={l.check ? 'warn' : ''}>
                <b>{l.title}</b>
                <span>{l.what}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">Summaries only. Groups with fewer than 5 rows are hidden. Think about re-identification: small groups, rare conditions, dates and places together can point to one person.</p>
          {check && (
            <label className="pop-check">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
              <span>I looked at the pinned figures and tables and they show nothing I should not share.</span>
            </label>
          )}
          {error && <p className="pb-warn">{error}</p>}
          <div className="row wrap ex-btns">
            {(['html', 'pdf', 'png'] as DashFormat[]).map((f) => (
              <button key={f} className={f === 'html' ? 'primary' : ''} disabled={!sure || busy !== null} onClick={() => go(f)}>
                {busy === f ? 'Saving…' : f === 'html' ? 'Web page (.html)' : f === 'pdf' ? 'PDF' : 'PNG image'}
              </button>
            ))}
          </div>
          {done && (
            <div className="ex-done">
              <span className="mono small">{done}</span>
              <button onClick={() => api.revealFile(done)}>Show in folder</button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
