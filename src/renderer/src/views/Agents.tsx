import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AGENT_COLORS, AUTONOMY_LABEL, agentById, agentsOf, MAIN_AGENT, patchAgent, ROLES, roleInfo, TONE_LABEL,
  type AgentLook, type AgentProject, type AgentRole, type ProjectAgent, type Autonomy, type ProjectFile, type Proposal, type Tone
} from '@shared/agents'
import type { Settings } from '@shared/types'
import { api, errText } from '../api'
import type { AgentsApi } from '../agentState'
import { AgentAvatar, type AvatarState } from '../components/AgentAvatar'
import { IArrowUp, ICheck, IChevron, IClose, IEdit, IFile, IFolder, IGear, IPlus, IShield, IStop, ITable, ITrash } from '../components/Icons'
import { Markdown } from '../components/Markdown'
import { ModelPicker } from '../components/ModelPicker'
import { ReceiptChip } from '../components/ReceiptChip'
import { StepCard } from '../components/StepCard'

const baseName = (p: string): string => p.split(/[\\/]/).pop() || p

interface Props {
  ag: AgentsApi
  settings: Settings
  setSettings: (s: Settings) => void
  goProviders: () => void
  goModels: () => void
  goStatement: () => void
  notify: (t: string) => void
}

/** The Agents panel: choose an agent, give it files, and work with it. It replaces the analysis screen while Agent mode is on. */
export function AgentsView(p: Props): JSX.Element {
  const { ag } = p
  if (ag.picking || !ag.current) return <Picker {...p} />
  return <Workspace key={ag.current.id} {...p} project={ag.current} />
}

// ------------------------------------------------------------------ picker and setup

function Picker(p: Props): JSX.Element {
  const [role, setRole] = useState<AgentRole | null>(null)
  if (role) return <Setup {...p} role={role} back={() => setRole(null)} />
  return (
    <div className="page ag-page">
      <div className="page-head">
        <div>
          <h1>Choose your agent</h1>
          <p className="muted">
            Agents do the work for you in a project: they read your tables, write formulas, clean data and make summaries. You see every step, and nothing in your files changes until you approve it.
          </p>
        </div>
        {p.ag.current && (
          <button className="btn ghost" onClick={p.ag.cancelPicking}>
            Back to {p.ag.current.name}
          </button>
        )}
      </div>
      <div className="ag-grid">
        {ROLES.map((r, i) => (
          <button key={r.role} className="ag-card" style={{ animationDelay: `${40 + i * 40}ms`, ['--ag' as string]: AGENT_COLORS[r.color].main, ['--ag-soft' as string]: AGENT_COLORS[r.color].soft }} onClick={() => setRole(r.role)}>
            <div className="ag-card-top">
              <AgentAvatar role={r.role} color={r.color} size={58} />
              <div>
                <div className="ag-card-name">{r.defaultName}</div>
                <div className="ag-card-title">{r.title}</div>
              </div>
            </div>
            <div className="ag-card-blurb">{r.blurb}</div>
            <ul className="ag-card-ex">
              {r.examples.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
            <div className="ag-card-limits">{r.limits}</div>
            <div className="ag-card-foot">
              <span className="ag-chip">{AUTONOMY_LABEL[r.autonomy].label}</span>
            </div>
          </button>
        ))}
      </div>
      <p className="muted small ag-fine">
        <IShield size={12} /> Agents are AI. They can be wrong, give no clinical advice, never send your rows to the AI, and cannot change a file you attached without your approval. <a onClick={p.goStatement}>Privacy statement</a>
      </p>
    </div>
  )
}

function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }): JSX.Element {
  return (
    <div className="ag-swatches" role="radiogroup" aria-label="Colour">
      {Object.entries(AGENT_COLORS).map(([k, c]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} title={c.label} className={`ag-swatch ${value === k ? 'on' : ''}`} style={{ background: c.main }} onClick={() => onChange(k)} />
      ))}
    </div>
  )
}

/** The settings of an agent. Used when creating one and when editing it. */
function AgentForm(p: {
  look: AgentLook
  setLook: (l: AgentLook) => void
  autonomy: Autonomy
  setAutonomy: (a: Autonomy) => void
  state?: AvatarState
}): JSX.Element {
  const { look } = p
  const info = roleInfo(look.role)
  return (
    <div className="ag-form">
      <div className="ag-preview">
        <AgentAvatar role={look.role} color={look.color} size={96} state={p.state ?? 'idle'} />
        <div>
          <div className="ag-preview-name">{look.name.trim() || info.defaultName}</div>
          <div className="ag-card-title">{info.title} · AI agent</div>
        </div>
      </div>
      <label className="fld">
        <span>Name</span>
        <input value={look.name} maxLength={30} placeholder={info.defaultName} onChange={(e) => p.setLook({ ...look, name: e.target.value })} />
        <small className="muted">Shown in the chat and the project. Reports also say "{info.title} agent". The name is not sent to the AI.</small>
      </label>
      <div className="fld">
        <span>Colour</span>
        <Swatches value={look.color} onChange={(c) => p.setLook({ ...look, color: c })} />
      </div>
      <div className="fld">
        <span>Voice</span>
        <div className="ag-seg">
          {(Object.keys(TONE_LABEL) as Tone[]).map((t) => (
            <button key={t} type="button" className={look.tone === t ? 'on' : ''} onClick={() => p.setLook({ ...look, tone: t })}>
              {TONE_LABEL[t]}
            </button>
          ))}
        </div>
        <small className="muted">Only the wording. Errors and uncertainty are shown the same way for every voice.</small>
      </div>
      {look.role === 'custom' && (
        <>
          <label className="fld">
            <span>Job description</span>
            <textarea rows={3} value={look.job ?? ''} placeholder="You check lab sample sheets for errors before I send them to the sequencer." onChange={(e) => p.setLook({ ...look, job: e.target.value })} />
          </label>
          <label className="fld">
            <span>Rules (one per line)</span>
            <textarea rows={3} value={look.rules ?? ''} placeholder={'Never edit column A.\nAlways make a copy.'} onChange={(e) => p.setLook({ ...look, rules: e.target.value })} />
            <small className="muted">The safety rules stay locked: no raw rows to the AI, your approval before any change to your files, no clinical advice.</small>
          </label>
        </>
      )}
      <div className="fld">
        <span>When it changes things</span>
        <div className="ag-radios">
          {(Object.keys(AUTONOMY_LABEL) as Autonomy[]).map((a) => (
            <label key={a} className={`ag-radio ${p.autonomy === a ? 'on' : ''}`}>
              <input type="radio" name="autonomy" checked={p.autonomy === a} onChange={() => p.setAutonomy(a)} />
              <span>
                <b>{AUTONOMY_LABEL[a].label}</b>
                <small className="muted">{AUTONOMY_LABEL[a].sub}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Attach tables: pick files, and pick sheets when an Excel file has several. */
function useAttach(onPicks: (picks: { path: string; sheets?: string[] }[]) => Promise<void>, notify: (t: string) => void): { start: () => void; dialog: JSX.Element | null; busy: boolean } {
  const [pending, setPending] = useState<{ path: string; sheets: string[]; chosen: string[] }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const finish = async (picks: { path: string; sheets?: string[] }[]): Promise<void> => {
    setBusy(true)
    try {
      await onPicks(picks)
    } finally {
      setBusy(false)
      setPending(null)
    }
  }
  const start = async (): Promise<void> => {
    try {
      const picked = await api.pickAgentFiles()
      if (!picked.length) return
      if (picked.every((f) => f.sheets.length <= 1)) return void (await finish(picked.map((f) => ({ path: f.path }))))
      setPending(picked.map((f) => ({ ...f, chosen: f.sheets.slice(0, 1) })))
    } catch (e) {
      notify(`Could not read the file: ${errText(e)}`)
    }
  }
  const dialog = pending ? (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setPending(null)}>
      <div className="modal sm">
        <div className="modal-head">
          <div className="modal-title">Which sheets should the agent use?</div>
          <button className="icon-btn" onClick={() => setPending(null)} aria-label="Close">
            <IClose size={16} />
          </button>
        </div>
        <div className="modal-scroll">
          {pending.map((f, i) => (
            <div key={f.path} className="ag-sheets">
              <div className="ag-sheets-file">
                <IFile size={14} /> {baseName(f.path)}
              </div>
              {f.sheets.length > 1 ? (
                f.sheets.map((s) => (
                  <label key={s} className="ag-check">
                    <input
                      type="checkbox"
                      checked={f.chosen.includes(s)}
                      onChange={(e) => setPending((all) => all && all.map((x, j) => (j === i ? { ...x, chosen: e.target.checked ? [...x.chosen, s] : x.chosen.filter((y) => y !== s) } : x)))}
                    />{' '}
                    {s}
                  </label>
                ))
              ) : (
                <span className="muted small">One table.</span>
              )}
            </div>
          ))}
          <div className="row end" style={{ marginTop: 14 }}>
            <button className="btn ghost" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button className="btn primary" disabled={busy || pending.every((f) => f.sheets.length > 1 && !f.chosen.length)} onClick={() => finish(pending.filter((f) => f.sheets.length <= 1 || f.chosen.length).map((f) => ({ path: f.path, sheets: f.sheets.length > 1 ? f.chosen : undefined })))}>
              {busy ? 'Reading…' : 'Attach'}
            </button>
          </div>
        </div>
      </div>
    </div>
  ) : null
  return { start, dialog, busy }
}

function Setup(p: Props & { role: AgentRole; back: () => void }): JSX.Element {
  const info = roleInfo(p.role)
  const [look, setLook] = useState<AgentLook>({ role: p.role, name: info.defaultName, color: info.color, tone: 'friendly' })
  const [autonomy, setAutonomy] = useState<Autonomy>(info.autonomy)
  const [project, setProject] = useState('')
  const [files, setFiles] = useState<ProjectFile[]>([])
  const [creating, setCreating] = useState(false)
  const attach = useAttach(async (picks) => {
    const added = await api.attachAgentFiles(picks)
    setFiles((cur) => [...cur.filter((f) => !added.some((a) => a.table === f.table)), ...added])
  }, p.notify)
  const defaultName = files.length ? baseName(files[0].path).replace(/\.[^.]+$/, '') : `${info.title} project`
  const create = async (): Promise<void> => {
    setCreating(true)
    try {
      await p.ag.create({ ...look, name: look.name.trim() || info.defaultName }, autonomy, files, project.trim() || defaultName)
    } finally {
      setCreating(false)
    }
  }
  return (
    <div className="page ag-page ag-setup" style={{ ['--ag' as string]: AGENT_COLORS[look.color].main, ['--ag-soft' as string]: AGENT_COLORS[look.color].soft }}>
      <button className="back-link" onClick={p.back}>
        <span className="back-chev">
          <IChevron size={12} />
        </span>
        All agents
      </button>
      <div className="page-head">
        <div>
          <h1>Set up {look.name.trim() || info.defaultName}</h1>
          <p className="muted">{info.blurb}</p>
        </div>
      </div>
      <div className="ag-setup-grid">
        <AgentForm look={look} setLook={setLook} autonomy={autonomy} setAutonomy={setAutonomy} />
        <div className="ag-form">
          <label className="fld">
            <span>Project name</span>
            <input value={project} placeholder={defaultName} maxLength={60} onChange={(e) => setProject(e.target.value)} />
          </label>
          <div className="fld">
            <span>Files</span>
            <div className="ag-files">
              {files.map((f) => (
                <div key={f.table} className="ag-file">
                  <ITable size={14} />
                  <span className="ag-file-name">{baseName(f.path)}</span>
                  {f.sheet && <span className="ag-chip">{f.sheet}</span>}
                  <button className="icon-btn" title="Remove" onClick={() => setFiles((c) => c.filter((x) => x.table !== f.table))}>
                    <IClose size={13} />
                  </button>
                </div>
              ))}
              <button className="btn" onClick={attach.start} disabled={attach.busy}>
                <IPlus size={13} /> {attach.busy ? 'Reading…' : files.length ? 'Attach more' : 'Attach Excel or CSV files'}
              </button>
            </div>
            <small className="muted">Read in place on this computer. The agent changes a file only after you approve, and a snapshot is kept so you can undo it. You can attach files later too.</small>
          </div>
          <div className="row end">
            <button className="btn ghost" onClick={p.back}>
              Cancel
            </button>
            <button className="btn primary" onClick={create} disabled={creating || (look.role === 'custom' && !(look.job ?? '').trim())} title={look.role === 'custom' && !(look.job ?? '').trim() ? 'Describe the job first' : undefined}>
              {creating ? 'Creating…' : `Start with ${look.name.trim() || info.defaultName}`}
            </button>
          </div>
        </div>
      </div>
      {attach.dialog}
    </div>
  )
}

// ------------------------------------------------------------------ workspace

function visibleText(t: string, streaming?: boolean): { text: string; writingCode: boolean } {
  if (!streaming) return { text: t, writingCode: false }
  const i = t.indexOf('```')
  return i >= 0 ? { text: t.slice(0, i), writingCode: true } : { text: t, writingCode: false }
}

const dash = (s: string): string => (s === '' ? '—' : s)

function ProposalCard({ p, canUndo, onDecide, onUndo }: { p: Proposal; canUndo: boolean; onDecide: (approve: boolean) => void; onUndo: () => void }): JSX.Element {
  const [answered, setAnswered] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!confirm) return
    const t = window.setTimeout(() => setConfirm(false), 5000)
    return () => window.clearTimeout(t)
  }, [confirm])
  const label: Record<Proposal['status'], string> = { proposed: 'Waiting for you', applied: 'Applied', rejected: 'Not applied', undone: 'Undone', failed: 'Failed' }
  const made = p.kind === 'newfile' || Boolean(p.resultPath && p.resultPath !== p.file) // a new file, or a copy: something that can simply be removed
  const more = p.count - p.preview.length
  return (
    <div className={`prop ${p.status}`}>
      <div className="prop-head">
        <span className="prop-icon">{p.kind === 'newfile' ? <IFile size={15} /> : <IEdit size={15} />}</span>
        <div className="grow">
          <div className="prop-title">{p.title}</div>
          <div className="prop-sub">{p.summary}</div>
        </div>
        <span className={`prop-status ${p.status}`}>{label[p.status]}</span>
      </div>
      <div className="prop-file">
        <IFile size={12} /> {baseName(p.file)}
        {p.sheet ? ` · ${p.sheet}` : ''} {p.original ? '· a file you attached' : '· new file'}
      </div>
      {p.copyReason && <div className="prop-note">Saved as a copy: {p.copyReason}. Your original stays untouched.</div>}
      {p.preview.length > 0 && (
        <div className="prop-table-wrap">
          <table className="prop-table">
            <thead>
              <tr>
                <th>Cell</th>
                <th>Now</th>
                <th>After</th>
                {p.check && <th>Check</th>}
              </tr>
            </thead>
            <tbody>
              {p.preview.map((r, i) => (
                <tr key={i}>
                  <td className="mono">{r.cell}</td>
                  <td className="muted">{dash(r.before)}</td>
                  <td className="mono">{r.after}</td>
                  {p.check && (
                    <td>
                      {r.expected !== undefined ? (
                        <span className={r.ok ? 'prop-ok' : 'prop-bad'}>
                          {r.ok ? '✓' : '✗'} {r.expected}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {more > 0 && <div className="prop-more">and {more.toLocaleString()} more {p.kind === 'column' ? 'rows' : 'cells'}</div>}
        </div>
      )}
      {p.check && (
        <div className="prop-check">
          {p.check.checked > 0 ? (
            <>
              <ICheck size={12} /> Formula check: {p.check.matched} of {p.check.checked} sampled rows agree ({p.check.note}).
            </>
          ) : (
            <>Formula check: {p.check.note}.</>
          )}
        </div>
      )}
      {p.warnings.map((w, i) => (
        <div key={i} className="prop-warn">
          {w}
        </div>
      ))}
      {p.status === 'proposed' && (
        <div className="prop-actions">
          <button className="btn primary" disabled={answered} onClick={() => { setAnswered(true); onDecide(true) }}>
            <ICheck size={13} /> {p.original ? 'Approve and apply' : 'Create the file'}
          </button>
          <button className="btn" disabled={answered} onClick={() => { setAnswered(true); onDecide(false) }}>
            Reject
          </button>
          <span className="muted small grow">{p.original && !p.copyReason ? 'A snapshot of the file is kept first, so you can undo.' : 'Your original file is not touched.'}</span>
        </div>
      )}
      {p.status === 'applied' && (
        <div className="prop-actions">
          <span className="prop-done">
            <ICheck size={13} /> {made ? 'Saved to' : 'Changed'} <b>{baseName(p.resultPath ?? p.file)}</b>
          </span>
          <span className="grow" />
          {p.resultPath && (
            <button className="btn ghost sm" onClick={() => api.revealFile(p.resultPath!)}>
              <IFolder size={12} /> Show in folder
            </button>
          )}
          {canUndo && (
            <button className={`btn sm ${confirm ? 'danger' : ''}`} onClick={() => (confirm ? onUndo() : setConfirm(true))}>
              {confirm ? (made ? 'Click again: delete the file' : 'Click again: put the file back') : 'Undo'}
            </button>
          )}
        </div>
      )}
      {p.status === 'failed' && <div className="prop-warn bad">{p.error}</div>}
    </div>
  )
}

function Workspace(p: Props & { project: AgentProject }): JSX.Element {
  const { ag, project } = p
  const agents = agentsOf(project)
  const act = agentById(project, project.activeAgent)
  const look = act.look
  const info = roleInfo(look.role)
  const col = AGENT_COLORS[look.color] ?? AGENT_COLORS.blue
  const agentName = look.name.trim() || info.defaultName
  const lookOf = (id?: string): AgentLook => agentById(project, id).look
  const [adding, setAdding] = useState(false)
  const [projSettings, setProjSettings] = useState(false)
  const [changing, setChanging] = useState(false)
  const [changeText, setChangeText] = useState('')
  const [q, setQ] = useState('')
  const [side, setSide] = useState(() => window.innerWidth >= 1300)
  const [editing, setEditing] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [justDone, setJustDone] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const provider = p.settings.providers.find((x) => x.id === p.settings.activeProviderId)
  const busy = ag.status !== null
  const cellIndex = useMemo(() => new Map(project.cells.map((c, i) => [c.id, i])), [project.cells])
  const proposalOf = useMemo(() => new Map(project.proposals.map((x) => [x.id, x])), [project.proposals])
  const attach = useAttach((picks) => ag.addFiles(picks), p.notify)

  // The character shows what the agent is doing.
  const waiting = ag.status === 'Waiting for your approval'
  const state: AvatarState = justDone ? 'done' : !busy ? 'idle' : ag.status === 'Thinking' || ag.status === 'Reading the result' || waiting ? 'thinking' : 'working'
  // On a narrow window the project panel would crowd the header, so it closes.
  useEffect(() => {
    const onResize = (): void => {
      if (window.innerWidth < 1200) setSide(false)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const wasBusy = useRef(false)
  useEffect(() => {
    if (wasBusy.current && !busy) {
      setJustDone(true)
      const t = window.setTimeout(() => setJustDone(false), 2600)
      wasBusy.current = false
      return () => window.clearTimeout(t)
    }
    wasBusy.current = busy
  }, [busy])

  // Keep the end of the conversation in view while the user is there.
  const pinned = useRef(true)
  useLayoutEffect(() => {
    const el = scroller.current
    const content = el?.firstElementChild
    if (!el || !content) return
    el.scrollTop = el.scrollHeight
    const onScroll = (): void => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90
    }
    const ro = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight
    })
    ro.observe(content)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
  }, [])
  useEffect(() => {
    const el = input.current
    if (!el) return
    const fit = (): void => {
      if (!el.offsetParent) return
      el.style.height = 'auto'
      el.style.height = Math.min(Math.max(el.scrollHeight, 28), 200) + 'px'
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el.parentElement ?? el)
    return () => ro.disconnect()
  }, [q])

  // Calling an agent with @: "@Tabs fix the dates" goes to Tabs, whoever is selected.
  const handleOf = (l: AgentLook): string => (l.name.trim() || roleInfo(l.role).defaultName).replace(/\s+/g, '')
  const mention = /(^|\s)@([^\s@]*)$/.exec(q)
  const mentionOpts = mention ? agents.filter((a) => handleOf(a.look).toLowerCase().startsWith(mention[2].toLowerCase())) : []
  const [mentionAt, setMentionAt] = useState(0)
  const pickMention = (a: ProjectAgent): void => {
    if (!mention) return
    setQ(q.slice(0, mention.index + mention[1].length) + '@' + handleOf(a.look) + ' ')
    input.current?.focus()
  }
  const send = (text: string): void => {
    let t = text.trim()
    if (!t || busy || !provider) return
    let to: string | undefined
    const m = agents.map((a) => ({ a, h: '@' + handleOf(a.look) })).find(({ h }) => new RegExp(`(^|\\s)${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i').test(t))
    if (m) {
      to = m.a.id
      t = t.replace(new RegExp(`(^|\\s)${m.h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i'), ' ').replace(/\s+/g, ' ').trim()
      if (!t) return
    }
    setQ('')
    pinned.current = true
    ag.send(t, to)
  }

  const lastPlan = [...project.items].reverse().find((x) => x.kind === 'plan')?.id
  const lastApplied = useMemo(() => {
    const m = new Map<string, string>()
    for (const x of project.proposals) if (x.status === 'applied' && x.original && x.resultPath === x.file) m.set(x.file, x.id)
    return m
  }, [project.proposals])
  const empty = project.items.length === 0
  const vars = { ['--ag' as string]: col.main, ['--ag-soft' as string]: col.soft }

  return (
    <div className="agents" style={vars}>
      <div className="agents-main">
        <header className={`topbar ag-top ${side ? 'side' : ''}`}>
          <div className="ag-team" role="tablist" aria-label="Agents in this project">
            {agents.map((a) => {
              const on = a.id === act.id
              const ai = roleInfo(a.look.role)
              const nm = a.look.name.trim() || ai.defaultName
              return (
                <button
                  key={a.id}
                  role="tab"
                  aria-selected={on}
                  className={`ag-who ${on ? 'on' : ''}`}
                  disabled={busy && !on}
                  style={{ ['--ag' as string]: (AGENT_COLORS[a.look.color] ?? AGENT_COLORS.blue).main }}
                  onClick={() => (on ? setEditing(true) : ag.selectAgent(a.id))}
                  title={on ? `${nm} · ${ai.title} · AI agent. Click for settings` : `Talk to ${nm}`}
                >
                  <AgentAvatar role={a.look.role} color={a.look.color} size={22} state={on ? state : 'idle'} />
                  <span className="ag-who-text">
                    <b>{nm}</b>
                  </span>
                </button>
              )
            })}
            {agents.length < 5 && (
              <button className="ag-add" onClick={() => setAdding(true)} disabled={busy} title="Add another agent to this project" aria-label="Add an agent">
                <IPlus size={14} />
              </button>
            )}
          </div>
          {renaming !== null ? (
            <input
              className="topbar-edit"
              autoFocus
              value={renaming}
              onChange={(e) => setRenaming(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => {
                if (renaming.trim()) ag.patch((x) => ({ ...x, name: renaming.trim() }))
                setRenaming(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') setRenaming(null)
              }}
            />
          ) : (
            <button className="topbar-title ag-proj" title="Rename the project" onClick={() => setRenaming(project.name)}>
              {project.name}
            </button>
          )}
          <div className="grow" />
          <button className="top-btn icon-only" onClick={() => setProjSettings(true)} title="Project settings: rename or delete" aria-label="Project settings">
            <IGear size={16} />
          </button>
          <button className={`top-btn icon-only ${side ? 'on' : ''}`} onClick={() => setSide((v) => !v)} title={side ? 'Hide the project panel' : 'Show files and changes'} aria-label="Project panel">
            <IFolder size={16} />{project.files.length ? <span className="count">{project.files.length}</span> : null}
          </button>
        </header>

        <div className="scroller" ref={scroller}>
          <div className="column">
            {empty ? (
              <div className="hero ag-hero">
                <AgentAvatar role={look.role} color={look.color} size={104} state={state} />
                <h1 className="hero-title">Hi, I'm {agentName}</h1>
                <p className="hero-sub">
                  Your {info.title.toLowerCase()} agent. {info.blurb} I show every step, and I never change your files without asking.
                </p>
                {project.files.length === 0 ? (
                  <div className="drop">
                    <div className="drop-icon">
                      <IFile size={22} />
                    </div>
                    <div className="drop-title">Attach a table to begin</div>
                    <div className="drop-sub">Excel, CSV or Parquet. Read in place on this computer, never uploaded.</div>
                    <button className="btn primary" onClick={attach.start} disabled={attach.busy}>
                      {attach.busy ? 'Reading…' : 'Attach tables'}
                    </button>
                  </div>
                ) : (
                  <div className="ag-files wide">
                    {project.files.map((f) => (
                      <div key={f.table} className="ag-file">
                        <ITable size={14} />
                        <span className="ag-file-name">{baseName(f.path)}</span>
                        {f.sheet && <span className="ag-chip">{f.sheet}</span>}
                      </div>
                    ))}
                  </div>
                )}
                <div className="ag-try">
                  {info.examples.map((e) => (
                    <button key={e} className="ag-try-chip" disabled={!provider || busy || project.files.length === 0} onClick={() => send(e)}>
                      {e}
                    </button>
                  ))}
                </div>
                {!provider && (
                  <div className="hint">
                    Choose an AI model first: <a onClick={p.goProviders}>set one up</a>.
                  </div>
                )}
                {act.autonomy === 'plan' && <div className="hint">This agent plans first: it proposes steps, you approve, then it works.</div>}
              </div>
            ) : (
              <div className="thread">
                {project.items.map((it) => {
                  switch (it.kind) {
                    case 'user':
                      return (
                        <div key={it.id} className="msg-user">
                          {agents.length > 1 && <span className="ag-to">to {lookOf(it.agentId).name.trim() || roleInfo(lookOf(it.agentId).role).defaultName}</span>}
                          {it.text}
                        </div>
                      )
                    case 'assistant': {
                      const v = visibleText(it.text ?? '', it.streaming)
                      return (
                        <div key={it.id} className="msg-ai ag-msg">
                          <AgentAvatar role={lookOf(it.agentId).role} color={lookOf(it.agentId).color} size={26} />
                          <div className="ag-msg-body">
                            {v.text.trim() ? <Markdown text={v.text} /> : !v.writingCode && <span className="typing"><i /><i /><i /></span>}
                            {v.writingCode && <div className="writing">Preparing a step…</div>}
                          </div>
                        </div>
                      )
                    }
                    case 'step': {
                      const c = project.cells.find((x) => x.id === it.cellId)
                      return c ? <StepCard key={it.id} cell={c} index={cellIndex.get(c.id) ?? 0} onRun={() => {}} busy readOnly /> : null
                    }
                    case 'proposal': {
                      const pr = it.proposalId ? proposalOf.get(it.proposalId) : undefined
                      return pr ? (
                        <ProposalCard key={it.id} p={pr} canUndo={!busy && (pr.kind === 'newfile' || pr.resultPath !== pr.file || lastApplied.get(pr.file) === pr.id)} onDecide={(a) => ag.decide(pr.id, a)} onUndo={() => ag.undo(pr)} />
                      ) : null
                    }
                    case 'plan':
                      return it.id === lastPlan && project.planPending ? (
                        <div key={it.id} className="plan-bar">
                          <span className="grow">
                            <b>{lookOf(it.agentId).name.trim() || agentName}</b> is waiting for your go-ahead. Reply to change the plan, or approve it.
                          </span>
                          <button className="btn primary" disabled={busy} onClick={() => ag.approvePlan()}>
                            <ICheck size={13} /> Approve the plan
                          </button>
                          <button className={`btn ${changing ? 'on' : ''}`} disabled={busy} onClick={() => setChanging((v) => !v)}>
                            {changing ? 'Cancel' : 'Change it'}
                          </button>
                          {changing && (
                            <form
                              className="plan-change"
                              onSubmit={(e) => {
                                e.preventDefault()
                                const t = changeText.trim()
                                if (!t || busy) return
                                setChangeText('')
                                setChanging(false)
                                send(t)
                              }}
                            >
                              <input autoFocus value={changeText} onChange={(e) => setChangeText(e.target.value)} placeholder="What should change in the plan?" maxLength={500} />
                              <button className="btn primary" type="submit" disabled={busy || !changeText.trim()}>
                                Send
                              </button>
                            </form>
                          )}
                        </div>
                      ) : null
                    case 'receipt':
                      return <ReceiptChip key={it.id} r={it.receipt!} />
                    case 'note':
                      return (
                        <div key={it.id} className="msg-note">
                          {it.text}
                        </div>
                      )
                    case 'error':
                      return (
                        <div key={it.id} className="msg-error">
                          {it.text}
                        </div>
                      )
                    default:
                      return null
                  }
                })}
                {busy && !project.items.some((x) => x.streaming) && (
                  <div className="status-line">
                    <span className="pulse-dot" /> {waiting ? 'Waiting for your approval above' : `${ag.status}…`}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="composer-wrap">
          <form
            className={`composer ${busy ? 'busy' : ''}`}
            onSubmit={(e) => {
              e.preventDefault()
              send(q)
            }}
          >
            <textarea
              ref={input}
              rows={1}
              placeholder={!provider ? 'Choose an AI model to start…' : agents.length > 1 && !project.planPending ? `Message ${agentName}, or type @ to call another agent…` : project.planPending ? `Reply to change the plan, or approve it above…` : project.files.length ? `Tell ${agentName} what to do with your files…` : 'Attach a table, then tell the agent what to do…'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (mentionOpts.length) {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault()
                    setMentionAt((i) => (i + (e.key === 'ArrowDown' ? 1 : mentionOpts.length - 1)) % mentionOpts.length)
                    return
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault()
                    pickMention(mentionOpts[mentionAt % mentionOpts.length])
                    return
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(q)
                }
              }}
            />
            {mentionOpts.length > 0 && (
              <div className="ag-mention" role="listbox">
                {mentionOpts.map((a, i) => (
                  <button key={a.id} type="button" role="option" aria-selected={i === mentionAt % mentionOpts.length} className={i === mentionAt % mentionOpts.length ? 'on' : ''} onMouseDown={(e) => (e.preventDefault(), pickMention(a))}>
                    <AgentAvatar role={a.look.role} color={a.look.color} size={22} />
                    <b>{handleOf(a.look)}</b>
                    <span className="muted small">{roleInfo(a.look.role).title}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="composer-bar">
              <button type="button" className="mpick-btn" onClick={attach.start} disabled={attach.busy} title="Attach more tables to this project">
                <IPlus size={12} />
                <span className="mpick-label">{attach.busy ? 'Reading…' : 'Attach'}</span>
              </button>
              <button type="button" className="mpick-btn ag-auto-btn" onClick={() => setEditing(true)} title={`${AUTONOMY_LABEL[act.autonomy].sub} Click to change.`}>
                <IShield size={12} />
                <span className="mpick-label">{AUTONOMY_LABEL[act.autonomy].label}</span>
              </button>
              <ModelPicker settings={p.settings} setSettings={p.setSettings} goProviders={p.goProviders} goModels={p.goModels} />
              <div className="grow" />
              {busy ? (
                <button type="button" className="send stop" onClick={ag.stop} title="Stop">
                  <IStop size={14} />
                </button>
              ) : (
                <button className="send" type="submit" disabled={!q.trim() || !provider} title="Send (Enter)">
                  <IArrowUp size={16} />
                </button>
              )}
            </div>
          </form>
          <div className="composer-foot">
            {agentName} is an AI agent and can be wrong. Results are model-generated, not clinical evidence. <a onClick={p.goStatement}>Privacy statement</a>
          </div>
        </div>
      </div>

      {side && (
        <aside className="agents-side">
          <div className="side-sec-title">
            Files
            <button className="side-add-icon" onClick={attach.start} title="Attach tables" disabled={attach.busy}>
              <IPlus size={14} />
            </button>
          </div>
          {project.files.length === 0 && <div className="side-empty">No files yet</div>}
          {project.files.map((f) => {
            const t = ag.info?.tables.find((x) => x.table === f.table)
            return (
              <div key={f.table} className="ag-sidefile">
                <ITable size={14} />
                <div className="grow">
                  <div className="ag-file-name" title={f.path}>
                    {baseName(f.path)}
                    {f.sheet ? ` · ${f.sheet}` : ''}
                  </div>
                  <div className="muted small">
                    {t?.missing ? 'File not found' : t ? `${t.rows.toLocaleString()} rows · ${t.kind === 'xlsx' ? 'Excel' : t.kind === 'csv' ? 'CSV' : 'other'}` : 'Reading…'}
                  </div>
                  {t && t.kind === 'xlsx' && !t.headerOk && !t.missing && <div className="ag-sidewarn">Header not in row 1: the agent will not write cells here.</div>}
                  {t && t.risky.filter((r) => r !== 'existing formulas').length > 0 && <div className="ag-sidewarn">Has {t.risky.filter((r) => r !== 'existing formulas').join(', ')}: changes go to a copy.</div>}
                </div>
                <button className="icon-btn" title="Remove from project (the file is not touched)" onClick={() => ag.removeFile(f.table)}>
                  <IClose size={13} />
                </button>
              </div>
            )
          })}

          <div className="side-sec-title" style={{ marginTop: 18 }}>
            Changes
          </div>
          {project.proposals.length === 0 && <div className="side-empty">Nothing proposed yet</div>}
          {[...project.proposals].reverse().map((x) => (
            <div key={x.id} className={`ag-change ${x.status}`}>
              <span className={`ag-dot ${x.status}`} />
              <div className="grow">
                <div className="ag-change-title">{x.title}</div>
                <div className="muted small">
                  {baseName(x.file)} · {x.status === 'proposed' ? 'waiting' : x.status}
                </div>
              </div>
              {x.status === 'applied' && x.resultPath && (
                <button className="icon-btn" title="Show in folder" onClick={() => api.revealFile(x.resultPath!)}>
                  <IFolder size={13} />
                </button>
              )}
            </div>
          ))}
          <div className="ag-lock">
            <IShield size={12} /> Locked rules: raw rows never go to the AI. Changes to your files need your approval and keep a snapshot. No clinical advice.
          </div>
        </aside>
      )}

      {editing && <EditAgent project={project} agent={act} close={() => setEditing(false)} patch={ag.patch} removeAgent={() => (ag.removeAgent(act.id), setEditing(false))} busy={busy} />}
      {projSettings && <ProjectSettings project={project} close={() => setProjSettings(false)} rename={(n) => ag.patch((x) => ({ ...x, name: n }))} remove={() => ag.remove(project.id)} busy={busy} />}
      {adding && <AddAgent close={() => setAdding(false)} add={(l, a) => (ag.addAgent(l, a), setAdding(false))} />}
      {attach.dialog}
    </div>
  )
}

function EditAgent({ project, agent, close, patch, removeAgent, busy }: { project: AgentProject; agent: ProjectAgent; close: () => void; patch: (fn: (p: AgentProject) => AgentProject) => void; removeAgent: () => void; busy: boolean }): JSX.Element {
  const [look, setLook] = useState(agent.look)
  const [autonomy, setAutonomy] = useState(agent.autonomy)
  const [delAgent, setDelAgent] = useState(false)
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal sm">
        <div className="modal-head">
          <div className="modal-title">Agent settings{project.extraAgents?.length ? ` · ${agent.look.name.trim() || roleInfo(agent.look.role).defaultName}` : ''}</div>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <IClose size={16} />
          </button>
        </div>
        <div className="modal-scroll">
          <AgentForm look={look} setLook={setLook} autonomy={autonomy} setAutonomy={setAutonomy} />
          {busy && <div className="prop-note">The agent is working. New settings apply from its next message.</div>}
          <div className="row end ag-modal-foot">
            {agent.id !== MAIN_AGENT && (
              <button className={`btn ${delAgent ? 'danger' : 'ghost'}`} onClick={() => (delAgent ? removeAgent() : setDelAgent(true))}>
                <ITrash size={13} /> {delAgent ? 'Click again to remove' : 'Remove agent'}
              </button>
            )}
            <span className="grow" />
            <button className="btn ghost" onClick={close}>
              Cancel
            </button>
            <button
              className="btn primary"
              onClick={() => {
                patch((x) => patchAgent(x, agent.id, (a) => ({ ...a, look: { ...look, name: look.name.trim() || roleInfo(look.role).defaultName }, autonomy })))
                close()
              }}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Add one more agent to the open project: pick a role, then name it. */
function AddAgent({ close, add }: { close: () => void; add: (look: AgentLook, autonomy: Autonomy) => void }): JSX.Element {
  const [role, setRole] = useState<AgentRole | null>(null)
  const info = role ? roleInfo(role) : null
  const [look, setLook] = useState<AgentLook | null>(null)
  const [autonomy, setAutonomy] = useState<Autonomy>('ask')
  const choose = (r: AgentRole): void => {
    const i = roleInfo(r)
    setRole(r)
    setLook({ role: r, name: i.defaultName, color: i.color, tone: 'friendly' })
    setAutonomy(i.autonomy)
  }
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal sm">
        <div className="modal-head">
          <div className="modal-title">{look && info ? `Add ${look.name.trim() || info.defaultName}` : 'Add an agent to this project'}</div>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <IClose size={16} />
          </button>
        </div>
        <div className="modal-scroll">
          {!look || !info ? (
            <>
              <p className="muted small">Agents in a project share the same files. Each keeps its own conversation, and every change still needs your approval.</p>
              <div className="ag-pick-list">
                {ROLES.map((r) => (
                  <button key={r.role} className="ag-pick" onClick={() => choose(r.role)} style={{ ['--ag' as string]: AGENT_COLORS[r.color].main }}>
                    <AgentAvatar role={r.role} color={r.color} size={40} />
                    <span>
                      <b>{r.defaultName}</b>
                      <small className="muted">{r.title}</small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <AgentForm look={look} setLook={setLook} autonomy={autonomy} setAutonomy={setAutonomy} />
              <div className="row end ag-modal-foot">
                <button className="btn ghost" onClick={() => (setRole(null), setLook(null))}>
                  Back
                </button>
                <span className="grow" />
                <button className="btn primary" disabled={look.role === 'custom' && !(look.job ?? '').trim()} onClick={() => add({ ...look, name: look.name.trim() || info.defaultName }, autonomy)}>
                  Add to project
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function ProjectSettings({ project, close, rename, remove, busy }: { project: AgentProject; close: () => void; rename: (n: string) => void; remove: () => void; busy: boolean }): JSX.Element {
  const [name, setName] = useState(project.name)
  const [del, setDel] = useState(false)
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal sm">
        <div className="modal-head">
          <div className="modal-title">Project settings</div>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <IClose size={16} />
          </button>
        </div>
        <div className="modal-scroll">
          <label className="fld">
            <span>Project name</span>
            <input value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && (rename(name.trim()), close())} />
          </label>
          <div className="fld">
            <span>Delete project</span>
            <small className="muted">Removes the project, its conversations and its snapshots from this app. Your Excel and CSV files are not deleted.</small>
          </div>
          <div className="row end ag-modal-foot">
            <button className={`btn ${del ? 'danger' : 'ghost'}`} disabled={busy} onClick={() => (del ? remove() : setDel(true))}>
              <ITrash size={13} /> {del ? 'Click again to delete' : 'Delete project'}
            </button>
            <span className="grow" />
            <button className="btn ghost" onClick={close}>
              Cancel
            </button>
            <button className="btn primary" disabled={!name.trim()} onClick={() => (rename(name.trim()), close())}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
