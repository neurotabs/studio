import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FOLDER_PREFIX, isFolderKey } from '../scope'
import { DASH_CSS, dashVarStyle, dateLabel, exportLines, GAP_PX, newDashboard, newPanel, PALETTES, ROW_PX, typeInfo, canRefresh } from '@shared/dashPage'
import { AGENT_COLORS, roleInfo, type AgentModel } from '@shared/agents'
import { AgentAvatar } from '../components/AgentAvatar'
import type { Settings, DashSuggestResult, Dashboard, DashboardMeta, DashFormat, DatasetProfile, Panel, PanelSpec, PanelType } from '@shared/types'
import { GENERATED_BANNER } from '@shared/types'
import { api, errText, uid } from '../api'
import { AgentModelPicker } from '../components/AgentModelPicker'
import { IClose, ICopy, IEdit, IEye, IGrip, IPalette, IPlus, IRefresh, IShare, ISpark, ITrash } from '../components/Icons'
import { PanelBuilder } from '../components/PanelBuilder'
import { PanelBody, useChartTips } from '../components/PanelView'

interface Props {
  datasets: DatasetProfile[]
  activeDs: string | null
  setActiveDs: (key: string) => void
  notify: (t: string) => void
  goData: () => void
  settings: Settings | null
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

export function DashboardsView({ datasets: all, activeDs, setActiveDs, notify, goData, settings }: Props): JSX.Element {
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
        settings={settings}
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

function Editor({ initial, datasets: openTables, onPick, notify, goData, onBack, settings }: { settings: Settings | null; initial: Dashboard; datasets: DatasetProfile[]; onPick: (table: string) => void; notify: (t: string) => void; goData: () => void; onBack: () => void }): JSX.Element {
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
  const [askModel, setAskModel] = useState<AgentModel | undefined>(() => {
    try {
      return JSON.parse(localStorage.getItem('nt-dash-model') ?? 'null') ?? undefined
    } catch {
      return undefined
    }
  })
  const pickAskModel = (m: AgentModel | undefined): void => {
    setAskModel(m)
    localStorage.setItem('nt-dash-model', JSON.stringify(m ?? null))
  }
  /** The panels as they were before the last approval, to undo it. */
  const [before, setBefore] = useState<Panel[] | null>(null)
  const say = (from: 'user' | 'dash', text: string): void => change((d) => ({ ...d, ask: [...(d.ask ?? []), { id: uid(), from, text }].slice(-60) }))
  const runAsk = async (table: string, request: string): Promise<void> => {
    const history = latest.current.ask ?? []
    say('user', request)
    setJob({ busy: true, startedAt: Date.now(), draft: null, error: null, name: DASH.defaultName })
    try {
      const r = await api.suggestPanels(table, request, { role: 'analyst', name: DASH.defaultName, model: askModel }, latest.current.panels.map((p) => p.title).filter(Boolean), history)
      const changes = r.panels.length || r.remove.length
      say(
        'dash',
        [r.note, changes ? `I propose ${r.panels.length ? `${r.panels.length} new panel${r.panels.length === 1 ? '' : 's'}${r.panels.length ? ` (${r.panels.map((p) => p.title).join(', ')})` : ''}` : ''}${r.panels.length && r.remove.length ? ' and ' : ''}${r.remove.length ? `removing ${r.remove.join(', ')}` : ''}.` : '', !r.note && !changes ? 'I have nothing to change for that.' : '', r.skipped.length ? `Skipped: ${r.skipped.join('; ')}` : '']
          .filter(Boolean)
          .join(' ')
      )
      setJob(changes ? { busy: false, startedAt: Date.now(), draft: r, error: null, name: DASH.defaultName } : null)
      notify(changes ? `${DASH.defaultName}'s proposal is ready to review.` : `${DASH.defaultName} replied.`)
    } catch (e) {
      setJob({ busy: false, startedAt: Date.now(), draft: null, error: errText(e), name: DASH.defaultName })
      notify(`${DASH.defaultName} could not finish: ${errText(e)}`)
    }
  }
  const applyAgent = (ps: Panel[], remove: string[]): void => {
    setBefore(latest.current.panels)
    change((d) => ({ ...d, panels: [...d.panels.filter((p) => !remove.includes(p.title)), ...ps] }))
    say('dash', `Done: ${ps.length} panel${ps.length === 1 ? '' : 's'} added${remove.length ? `, ${remove.length} removed` : ''}.`)
    notify(`${DASH.defaultName} finished building the dashboard: ${ps.length} panel${ps.length === 1 ? '' : 's'} added${remove.length ? `, ${remove.length} removed` : ''}.`)
  }
  const undoAgent = (): void => {
    if (!before) return
    change((d) => ({ ...d, panels: before }))
    setBefore(null)
    say('dash', 'Undone: the panels are back as they were.')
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
      {aiOpen && <AskDash dark={dash.theme === 'dark'} vars={vars} datasets={datasets} messages={dash.ask ?? []} job={job} settings={settings} model={askModel} setModel={pickAskModel} onRun={runAsk} onDiscard={() => setJob(null)} onPick={onPick} onClose={() => setAiOpen(false)} onApprove={applyAgent} onUndo={before ? undoAgent : undefined} goData={goData} />}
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

const DASH = roleInfo('analyst')
const CHIPS = ['Give me an overview dashboard', 'Add a panel by age group', 'What does this dashboard show?']

interface AskProps {
  /** The dashboard's theme and colours, so previews look like its panels. */
  dark: boolean
  vars: React.CSSProperties
  datasets: DatasetProfile[]
  messages: NonNullable<Dashboard['ask']>
  job: AskJob | null
  settings: Settings | null
  model: AgentModel | undefined
  setModel: (m: AgentModel | undefined) => void
  onRun: (table: string, request: string) => void
  onDiscard: () => void
  onPick: (table: string) => void
  onClose: () => void
  onApprove: (p: Panel[], remove: string[]) => void
  onUndo?: () => void
  goData: () => void
}

/** "Ask agent": a chat with Dash about this dashboard. Changes are proposals; nothing changes until approved. */
function AskDash({ dark, vars, datasets, messages, job, settings, model, setModel, onRun, onDiscard, onPick, onClose, onApprove, onUndo, goData }: AskProps): JSX.Element {
  const [table, setTable] = useState(datasets[0]?.name ?? '')
  const [text, setText] = useState('')
  const [drop, setDrop] = useState<Set<string>>(new Set())
  const draft = job?.draft ?? null
  const busy = Boolean(job?.busy)
  const [now, setNow] = useState(Date.now())
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (draft) setDrop(new Set(draft.remove))
  }, [draft])
  useEffect(() => {
    if (!busy) return
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [busy])
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [messages.length, busy, draft])
  const sec = job ? (now - job.startedAt) / 1000 : 0
  const col = (AGENT_COLORS[DASH.color] ?? AGENT_COLORS.blue).main
  const send = (t: string): void => {
    if (!t.trim() || busy || !table) return
    setText('')
    onDiscard()
    onRun(table, t.trim())
  }

  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal dchat" role="dialog" aria-label={`Ask ${DASH.defaultName}`} style={{ ['--ag' as string]: col }}>
        <div className="dchat-head">
          <AgentAvatar role="analyst" color={DASH.color} size={28} state={busy ? 'thinking' : 'idle'} />
          <div>
            <b>{DASH.defaultName}</b>
            <span className="muted small">{DASH.title} · AI agent</span>
          </div>
          <span className="grow" />
          {datasets.length > 0 && (
            <select value={table} onChange={(e) => (setTable(e.target.value), onPick(e.target.value))} title="Table to work on">
              {datasets.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          <button className="icon-btn" onClick={onClose} title="Close (Dash keeps working)">
            <IClose size={15} />
          </button>
        </div>
        <div className="dchat-body">
          {!datasets.length ? (
            <>
              <p className="muted">Open a table first. {DASH.defaultName} sees column names and summary statistics, never the rows.</p>
              <button onClick={() => (onClose(), goData())}>Go to Data</button>
            </>
          ) : (
            <>
              {messages.length === 0 && (
                <div className="dchat-empty">
                  <p className="muted small">Tell {DASH.defaultName} what this dashboard should show or change. Your request, panel titles, column names and summaries are sent; raw rows never are.</p>
                  {CHIPS.map((c) => (
                    <button key={c} className="btn sm" onClick={() => send(c)}>
                      {c}
                    </button>
                  ))}
                </div>
              )}
              {messages.map((m) =>
                m.from === 'user' ? (
                  <div key={m.id} className="dchat-me">
                    {m.text}
                  </div>
                ) : (
                  <div key={m.id} className="dchat-ai">
                    <AgentAvatar role="analyst" color={DASH.color} size={20} />
                    <span>{m.text}</span>
                  </div>
                )
              )}
              {busy && (
                <div className="dchat-ai">
                  <AgentAvatar role="analyst" color={DASH.color} size={20} state="thinking" />
                  <span className="muted">
                    <span className="pulse-dot" /> {sec < 2 ? 'Checking the columns' : sec < 8 ? 'Designing the panels' : 'Building them from computed results'}…
                  </span>
                </div>
              )}
              {job?.error && <p className="pb-warn">{job.error}</p>}
              {draft && (
                <div className="dchat-card">
                  <b>Proposal</b>
                  {draft.panels.map((p) => (
                    <div key={p.id} className="dchat-prev">
                      <span className="small">{p.title}</span>
                      <div className={`dash in-app dchat-prev-body ${dark ? 'dk' : 'lt'}`} style={vars}>
                        <section className="card">
                          <PanelBody panel={p} uid={`ask-${p.id}`} />
                        </section>
                      </div>
                    </div>
                  ))}
                  {draft.remove.map((t) => (
                    <label key={t} className="ag-check">
                      <input type="checkbox" checked={drop.has(t)} onChange={(e) => setDrop((s) => { const n = new Set(s); e.target.checked ? n.add(t) : n.delete(t); return n })} /> Remove "{t}"
                    </label>
                  ))}
                  <span className="muted small">{draft.sent}</span>
                  <div className="row">
                    <button className="primary" disabled={!draft.panels.length && !drop.size} onClick={() => (onApprove(draft.panels, [...drop]), onDiscard())}>
                      Approve
                    </button>
                    <button onClick={onDiscard}>Reject</button>
                  </div>
                </div>
              )}
              {onUndo && !draft && !busy && (
                <button className="btn sm dchat-undo" onClick={onUndo}>
                  Undo the last change
                </button>
              )}
              <div ref={end} />
            </>
          )}
        </div>
        {datasets.length > 0 && (
          <form className="dchat-foot" onSubmit={(e) => (e.preventDefault(), send(text))}>
            <textarea
              autoFocus
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(text)
                }
              }}
              placeholder={`Message ${DASH.defaultName}, for example: add HbA1c by age group`}
            />
            <div className="dchat-bar">
              {settings && <AgentModelPicker settings={settings} value={model} onChange={setModel} usage={null} goProviders={onClose} goModels={onClose} />}
              <span className="grow" />
              <button className="primary" disabled={busy || !text.trim()}>
                Send
              </button>
            </div>
          </form>
        )}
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
