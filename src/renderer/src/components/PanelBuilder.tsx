import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { dashVarStyle, newPanel, TYPES, typeInfo } from '@shared/dashPage'
import type { Dashboard, DatasetProfile, Panel, PanelAgg, PanelData, PanelSpec, PanelType } from '@shared/types'
import { api, errText } from '../api'
import { IClose } from './Icons'
import { PanelBody, useChartTips } from './PanelView'

const AGGS: { id: PanelAgg; label: string }[] = [
  { id: 'count', label: 'Count of rows' },
  { id: 'mean', label: 'Average' },
  { id: 'median', label: 'Median' },
  { id: 'sum', label: 'Total' },
  { id: 'pct', label: 'Percent (yes / no)' }
]

/** A tiny picture for each panel type. */
export function TypeGlyph({ type }: { type: PanelType }): JSX.Element {
  const c = 'currentColor'
  const g = (children: JSX.Element): JSX.Element => (
    <svg width="34" height="24" viewBox="0 0 34 24" fill="none" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
  switch (type) {
    case 'number': return g(<text x="17" y="18" textAnchor="middle" fontSize="17" fontWeight="700" fill={c} stroke="none">12</text>)
    case 'bar': return g(<><rect x="5" y="11" width="6" height="11" rx="1.5" /><rect x="14" y="4" width="6" height="18" rx="1.5" /><rect x="23" y="14" width="6" height="8" rx="1.5" /></>)
    case 'hbar': return g(<><rect x="4" y="4" width="22" height="5" rx="2" /><rect x="4" y="11" width="15" height="5" rx="2" /><rect x="4" y="18" width="9" height="4" rx="2" /></>)
    case 'line': return g(<path d="M3 19C9 19 9 8 15 10s7 10 12 2 4-5 5-6" />)
    case 'area': return g(<><path d="M3 20C9 20 9 9 15 11s7 8 12 1 4-4 5-5V22H3z" fill={c} fillOpacity=".25" /><path d="M3 20C9 20 9 9 15 11s7 8 12 1 4-4 5-5" /></>)
    case 'donut': return g(<><circle cx="17" cy="12" r="8" /><circle cx="17" cy="12" r="3.5" /></>)
    case 'hist': return g(<><rect x="4" y="14" width="5" height="8" /><rect x="9" y="7" width="5" height="15" /><rect x="14" y="3" width="5" height="19" /><rect x="19" y="9" width="5" height="13" /><rect x="24" y="16" width="5" height="6" /></>)
    case 'heat': return g(<><rect x="5" y="3" width="7" height="5" fillOpacity=".3" fill={c} /><rect x="13" y="3" width="7" height="5" /><rect x="21" y="3" width="7" height="5" fillOpacity=".7" fill={c} /><rect x="5" y="10" width="7" height="5" /><rect x="13" y="10" width="7" height="5" fillOpacity=".9" fill={c} /><rect x="21" y="10" width="7" height="5" fillOpacity=".4" fill={c} /><rect x="5" y="17" width="7" height="5" fillOpacity=".6" fill={c} /><rect x="13" y="17" width="7" height="5" /><rect x="21" y="17" width="7" height="5" /></>)
    case 'table': return g(<><rect x="4" y="3" width="26" height="18" rx="3" /><path d="M4 9h26M4 15h26M14 3v18" /></>)
    case 'text': return g(<path d="M5 6h24M5 12h24M5 18h14" />)
    default: return g(<rect x="5" y="4" width="24" height="16" rx="3" />)
  }
}

interface Props {
  datasets: DatasetProfile[]
  onPick?: (table: string) => void
  dash: Pick<Dashboard, 'palette' | 'theme'>
  initial?: Panel
  nextColor: number
  onSave: (p: Panel) => void
  onClose: () => void
}

/** Add or edit one panel: choose what to show, see it update, save. */
export function PanelBuilder({ datasets, onPick, dash, initial, nextColor, onSave, onClose }: Props): JSX.Element {
  const pinned = Boolean(initial && !initial.spec && initial.type !== 'text')
  const [type, setType] = useState<PanelType>(initial?.type ?? 'bar')
  const [table, setTable] = useState(initial?.spec?.table ?? datasets[0]?.name ?? '')
  const [x, setX] = useState(initial?.spec?.x ?? '')
  const [y, setY] = useState(initial?.spec?.y ?? '')
  const [by, setBy] = useState(initial?.spec?.by ?? '')
  const [agg, setAgg] = useState<PanelAgg>(initial?.spec?.agg ?? 'count')
  const [bins, setBins] = useState<number | ''>(initial?.spec?.bins ?? '')
  const [eq, setEq] = useState(initial?.spec?.eq ?? '')
  const [cols, setCols] = useState<string[]>(initial?.spec?.cols ?? [])
  const [text, setText] = useState(initial?.data.kind === 'text' ? initial.data.text : '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [subtitle, setSubtitle] = useState(initial?.subtitle ?? '')
  const [touched, setTouched] = useState(Boolean(initial?.title))
  const [preview, setPreview] = useState<{ data: PanelData; title: string; subtitle: string } | null>(initial && initial.spec ? { data: initial.data, title: initial.title, subtitle: initial.subtitle ?? '' } : null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useChartTips(rootRef)

  const prof = datasets.find((d) => d.name === table)
  const columns = prof?.columns ?? []
  const usable = columns.filter((c) => !c.piiFlags.length)
  const numeric = usable.filter((c) => c.kind === 'numeric' || c.kind === 'boolean')
  const info = typeInfo(type)

  // Which fields this chart needs.
  const needs = {
    x: ['bar', 'hbar', 'donut', 'line', 'area', 'hist', 'heat'].includes(type),
    y: type === 'heat' || (['number', 'bar', 'hbar', 'line', 'area'].includes(type) && agg !== 'count') || type === 'number',
    agg: ['number', 'bar', 'hbar', 'donut', 'line', 'area'].includes(type),
    by: ['bar', 'hbar', 'line', 'area', 'table'].includes(type),
    bins: ['hist', 'line', 'area', 'heat', 'bar', 'hbar'].includes(type),
    eq: type === 'number' && agg === 'pct',
    cols: type === 'table'
  }
  const spec: PanelSpec = useMemo(() => {
    const s: PanelSpec = { table }
    if (needs.x && x) s.x = x
    if (needs.y && y) s.y = y
    if (needs.agg) s.agg = agg
    if (needs.by && by) s.by = by
    if (needs.bins && bins) s.bins = Number(bins)
    if (needs.eq && eq) s.eq = eq
    if (needs.cols && cols.length) s.cols = cols
    return s
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, x, y, by, agg, bins, eq, cols, type])

  const ready =
    type === 'text' ? text.trim().length > 0 :
    pinned ? true :
    !!table && (
      type === 'number' ? agg === 'count' || !!y :
      type === 'hist' ? !!x :
      type === 'heat' ? !!x && !!y :
      type === 'table' ? true :
      !!x && (agg === 'count' || !!y)
    )

  // Recompute the preview when the choices change.
  useEffect(() => {
    if (!ready || type === 'text' || pinned) return
    let live = true
    setBusy(true)
    const t = window.setTimeout(async () => {
      try {
        const r = await api.computePanel(type, spec)
        if (!live) return
        setPreview(r)
        setError(null)
        if (!touched) setTitle(r.title)
        if (!touched) setSubtitle(r.subtitle)
      } catch (e) {
        if (live) {
          setError(errText(e))
          setPreview(null)
        }
      } finally {
        if (live) setBusy(false)
      }
    }, 260)
    return () => {
      live = false
      window.clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, spec, ready])

  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const pickType = (t: PanelType): void => {
    setType(t)
    setError(null)
    setPreview(null)
    if (!touched) setTitle('')
    if (t === 'number') setAgg((a) => a)
  }

  const save = (): void => {
    if (type === 'text') {
      const data: PanelData = { kind: 'text', text }
      onSave(initial ? { ...initial, title, subtitle: subtitle || undefined, data, updatedAt: new Date().toISOString() } : newPanel('text', data, title))
      return
    }
    if (pinned && initial) return onSave({ ...initial, title, subtitle: subtitle || undefined })
    if (!preview) return
    const base = { subtitle: subtitle || undefined, spec, updatedAt: new Date().toISOString() }
    if (initial) onSave({ ...initial, ...base, type, title: title || preview.title, data: preview.data })
    else onSave(newPanel(type, preview.data, title || preview.title, { ...base, color: nextColor % 3 }))
  }

  const previewPanel: Panel | null = preview ? newPanel(type, preview.data, title || preview.title, { subtitle, color: initial?.color ?? nextColor % 3 }) : null
  const textPanel: Panel | null = type === 'text' ? newPanel('text', { kind: 'text', text: text || ' ' }, '') : null
  const shown = type === 'text' ? textPanel : previewPanel

  const colSelect = (value: string, set: (v: string) => void, list = usable, blank = 'Choose a column'): JSX.Element => (
    <select value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{blank}</option>
      {list.map((c) => (
        <option key={c.name} value={c.name}>
          {c.name}
        </option>
      ))}
    </select>
  )

  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal pb" ref={rootRef}>
        <div className="modal-head">
          <div className="modal-title">{initial ? 'Edit panel' : 'Add a panel'}</div>
          <button className="icon-btn" onClick={onClose} title="Close (Esc)">
            <IClose size={15} />
          </button>
        </div>
        <div className="pb-body">
          <div className="pb-left">
            {!pinned && (
              <>
                <div className="pb-label">Type</div>
                <div className="pb-types">
                  {TYPES.map((t) => (
                    <button key={t.type} className={`pb-type ${type === t.type ? 'on' : ''}`} onClick={() => pickType(t.type)} title={t.hint}>
                      <TypeGlyph type={t.type} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {pinned && <p className="muted small">This is a {info.label.toLowerCase()} pinned from an analysis. You can rename it.</p>}

            {type !== 'text' && !pinned && (
              <>
                {datasets.length === 0 ? (
                  <p className="pb-warn">Open a table in Data first. The panel is computed on this computer from that table.</p>
                ) : (
                  <label className="pb-field">
                    <span>Table</span>
                    <select
                      value={table}
                      onChange={(e) => {
                        setTable(e.target.value)
                        onPick?.(e.target.value)
                        setX('')
                        setY('')
                        setBy('')
                        setCols([])
                      }}
                    >
                      {datasets.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name} ({d.rows.toLocaleString()} rows)
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {needs.agg && (
                  <label className="pb-field">
                    <span>Show</span>
                    <select value={agg} onChange={(e) => setAgg(e.target.value as PanelAgg)}>
                      {AGGS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {needs.x && (
                  <label className="pb-field">
                    <span>{type === 'heat' ? 'Across (X)' : type === 'hist' ? 'Column' : type === 'line' || type === 'area' ? 'Along (X)' : 'Groups (X)'}</span>
                    {colSelect(x, setX, type === 'hist' ? numeric : usable)}
                  </label>
                )}
                {needs.y && (
                  <label className="pb-field">
                    <span>{type === 'heat' ? 'Down (Y)' : type === 'number' ? 'Column' : 'Of column (Y)'}</span>
                    {colSelect(y, setY, type === 'heat' ? usable : agg === 'pct' || agg === 'count' ? usable : numeric)}
                  </label>
                )}
                {needs.eq && (
                  <label className="pb-field">
                    <span>Counts as "yes" when value is</span>
                    <input value={eq} onChange={(e) => setEq(e.target.value)} placeholder="Leave empty for 1 / True" />
                  </label>
                )}
                {needs.by && (
                  <label className="pb-field">
                    <span>{type === 'table' ? 'One row per' : 'Split by'} (optional)</span>
                    {colSelect(by, setBy, usable, 'None')}
                  </label>
                )}
                {needs.cols && (
                  <div className="pb-field">
                    <span>Columns to summarise (none = the first few)</span>
                    <div className="pb-chips">
                      {usable.slice(0, 40).map((c) => (
                        <button key={c.name} className={`chip-btn ${cols.includes(c.name) ? 'on' : ''}`} onClick={() => setCols((l) => (l.includes(c.name) ? l.filter((n) => n !== c.name) : [...l, c.name].slice(0, 8)))}>
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {needs.bins && (
                  <label className="pb-field">
                    <span>Number of ranges for numeric columns (optional)</span>
                    <input type="number" min={3} max={40} value={bins} onChange={(e) => setBins(e.target.value ? Number(e.target.value) : '')} placeholder="Automatic" />
                  </label>
                )}
                {columns.length > usable.length && <p className="muted small">Columns that look like identifiers are not offered, so they cannot end up on a dashboard.</p>}
              </>
            )}

            {type === 'text' && (
              <label className="pb-field">
                <span>Text (# heading, - list, **bold**)</span>
                <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={'# About this dashboard\nData source, date and anything a reader should know.'} />
              </label>
            )}

            <label className="pb-field">
              <span>Title</span>
              <input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setTouched(true)
                }}
                placeholder={preview?.title ?? 'Panel title'}
              />
            </label>
            {type !== 'text' && (
              <label className="pb-field">
                <span>Subtitle (optional)</span>
                <input
                  value={subtitle}
                  onChange={(e) => {
                    setSubtitle(e.target.value)
                    setTouched(true)
                  }}
                />
              </label>
            )}
          </div>

          <div className="pb-right">
            <div className="pb-label">Preview {busy && <span className="muted small">updating…</span>}</div>
            <div className={`dash ${dash.theme === 'dark' ? 'dk' : 'lt'} pb-stage`} style={dashVarStyle(dash) as React.CSSProperties}>
              {shown ? (
                <section className={`card t-${shown.type} pb-card`} style={{ animation: 'none' }}>
                  {(shown.title || shown.subtitle) && (
                    <div className="ch">
                      <h3>{shown.title}</h3>
                      {shown.subtitle && <p>{shown.subtitle}</p>}
                    </div>
                  )}
                  <PanelBody key={`${type}-${shown.title}`} panel={shown} uid="pv" />
                </section>
              ) : (
                <div className="pb-empty">{error ? error : ready ? 'Working it out…' : type === 'text' ? 'Type some text.' : 'Choose what to show and the preview appears here.'}</div>
              )}
            </div>
            {error && shown && <p className="pb-warn">{error}</p>}
            <p className="muted small">Only aggregates are kept. Groups with fewer than 5 rows are hidden.</p>
          </div>
        </div>
        <div className="pb-foot">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!ready || (type !== 'text' && !pinned && !preview)} onClick={save}>
            {initial ? 'Save changes' : 'Add to dashboard'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
