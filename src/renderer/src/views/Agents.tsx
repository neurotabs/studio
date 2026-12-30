import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AGENT_COLORS, AUTONOMY_LABEL, agentById, agentsOf, MAIN_AGENT, patchAgent, ROLES, roleInfo, TONE_LABEL,
  type AgentLook, type Goal, type AgentProject, type SavedAgent, type AgentRole, type ProjectAgent, type Autonomy, type ProjectFile, type ProjectFolder, type Proposal, type Tone,
  lookTitle
} from '@shared/agents'
import type { Settings } from '@shared/types'
import { visibleText } from '../visibleText'
import { parseTeam, picOf, MAX_TEAM } from '@shared/team'
import { api, errText } from '../api'
import type { AgentsApi } from '../agentState'
import { AgentAvatar, AVATAR_CHOICES, type AvatarState } from '../components/AgentAvatar'
import { IArrowUp, ICheck, IChevron, IClose, IEdit, IFile, IFolder, IGear, IPlus, IRefresh, IShield, IStop, ITable, ITrash } from '../components/Icons'
import { Diff, Formula } from '../components/Formula'
import { Markdown } from '../components/Markdown'
import { AgentModelPicker } from '../components/AgentModelPicker'
import { ReceiptChip } from '../components/ReceiptChip'
import { StepCard } from '../components/StepCard'

const baseName = (p: string): string => p.split(/[\\/]/).pop() || p
/** A long file name cut in the middle so the ending (the type) stays visible. */
const shortName = (n: string, max = 28): string => {
  if (n.length <= max) return n
  const dot = n.lastIndexOf('.')
  const ext = dot > 0 && n.length - dot <= 6 ? n.slice(dot) : ''
  return `${n.slice(0, max - ext.length - 1)}…${ext}`
}

type Mentionable = { kind: 'agent' | 'file'; token: string; label: string; sub: string; ai?: string; agent?: ProjectAgent }
const order: Record<Mentionable['kind'], number> = { agent: 0, file: 1 }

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
  const [saved, setSaved] = useState<SavedAgent | null>(null)
  const [chooser, setChooser] = useState(false)
  if (chooser && !role) return <SavedChooser library={p.ag.library} back={() => setChooser(false)} remove={p.ag.removeFromLibrary} usage={p.ag.libraryUsage} reuse={(s) => (setSaved(s), setRole(s.look.role))} build={() => (setSaved(null), setRole('custom'))} />
  if (role) return <Setup {...p} role={role} saved={saved} back={() => (setRole(null), setSaved(null))} />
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
          <button key={r.role} className="ag-card" style={{ animationDelay: `${40 + i * 40}ms`, ['--ag' as string]: AGENT_COLORS[r.color].main, ['--ag-soft' as string]: AGENT_COLORS[r.color].soft }} onClick={() => (r.role === 'custom' && p.ag.library.length ? setChooser(true) : setRole(r.role))}>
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
              {r.role === 'custom' && p.ag.library.length > 0 && <span className="ag-chip ag-chip-saved">{p.ag.library.length} saved</span>}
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

const GOAL_LABEL: Record<Goal['status'], string> = { draft: 'Needs a plan', planned: 'Plan ready', active: 'On track', blocked: 'Waiting for you', done: 'Done' }

/** Goals the agent works on across sessions, and what it remembers. */
function GoalsMemory({ project, ag, agents, close, busy }: { project: AgentProject; ag: AgentsApi; agents: ProjectAgent[]; close: () => void; busy: boolean }): JSX.Element {
  const notes = project.memory ?? []
  const proposed = notes.filter((n) => n.status === 'proposed')
  const kept = notes.filter((n) => n.status === 'kept')
  const goals = project.goals ?? []
  const [tab, setTab] = useState<'goals' | 'memory'>(proposed.length ? 'memory' : 'goals')
  const [form, setForm] = useState<{ outcome: string; doneWhen: string; constraints: string; deadline: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [note, setNote] = useState('')
  const [kind, setKind] = useState<'fact' | 'playbook'>('fact')
  const [title, setTitle] = useState('')
  const nameOf = (id: string): string => {
    const a = agents.find((x) => x.id === id)
    return a ? a.look.name.trim() || roleInfo(a.look.role).defaultName : 'Agent'
  }
  const colorOf = (id: string): string => (AGENT_COLORS[agents.find((x) => x.id === id)?.look.color ?? 'blue'] ?? AGENT_COLORS.blue).main
  const addGoal = (): void => {
    if (!form?.outcome.trim()) return
    ag.addGoal({ outcome: form.outcome.trim(), doneWhen: form.doneWhen.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8), constraints: form.constraints.trim(), deadline: form.deadline || undefined })
    setForm(null)
  }
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal gm">
        <div className="gm-head">
          <div>
            <div className="modal-title">Goals and memory</div>
            <div className="muted small">Work that continues across sessions, and what your agents remember.</div>
          </div>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <IClose size={16} />
          </button>
        </div>
        <div className="gm-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'goals'} className={tab === 'goals' ? 'on' : ''} onClick={() => setTab('goals')}>
            Goals {goals.length > 0 && <span className="gm-count">{goals.length}</span>}
          </button>
          <button role="tab" aria-selected={tab === 'memory'} className={tab === 'memory' ? 'on' : ''} onClick={() => setTab('memory')}>
            Memory {proposed.length > 0 ? <span className="gm-count hot">{proposed.length} to review</span> : kept.length > 0 ? <span className="gm-count">{kept.length}</span> : null}
          </button>
        </div>
        <div className="gm-body" key={tab}>
          {tab === 'goals' && (
            <>
              <p className="gm-intro">Give an agent a goal. It plans first, you approve each step with Continue, and it only calls the goal done when its checks pass. Changes to files still wait for your approval.</p>
              {goals.length === 0 && !form && (
                <div className="gm-empty">
                  <div className="gm-empty-title">No goals yet</div>
                  <div className="muted small">For example: “Get cohort.xlsx ready for modelling”, with checks such as “no duplicate rows”.</div>
                </div>
              )}
              {goals.map((g) => {
                const done = g.steps.filter((s) => s.done).length
                const pct = g.steps.length ? Math.round((done / g.steps.length) * 100) : 0
                return (
                  <div key={g.id} className={`gm-goal ${g.status}`}>
                    <div className="gm-goal-top">
                      <span className="gm-dot" style={{ background: colorOf(g.agentId) }} title={nameOf(g.agentId)} />
                      <div className="gm-goal-title">{g.outcome}</div>
                      <span className={`gm-pill ${g.status}`}>{GOAL_LABEL[g.status]}</span>
                    </div>
                    <div className="gm-progress" aria-label={`${pct}% done`}>
                      <i style={{ width: `${g.status === 'done' ? 100 : pct}%` }} />
                    </div>
                    <div className="gm-meta">
                      {nameOf(g.agentId)} · {g.steps.length ? `${done} of ${g.steps.length} steps` : 'no plan yet'} · run {g.runs} of {g.maxRuns}
                      {g.deadline ? ` · by ${g.deadline}` : ''}
                    </div>
                    {g.status === 'blocked' && g.question && (
                      <div className="gm-ask">
                        <b>{nameOf(g.agentId)} asks:</b> {g.question}
                        <div className="muted small">Answer in the chat, then press Continue.</div>
                      </div>
                    )}
                    {(g.steps.length > 0 || g.doneWhen.length > 0) && (
                      <details className="gm-details" open={g.status !== 'done'}>
                        <summary>Steps and checks</summary>
                        {g.steps.length > 0 && (
                          <ul className="gm-steps">
                            {g.steps.map((st, i) => (
                              <li key={i} className={st.done ? 'done' : ''}>
                                <label>
                                  <input type="checkbox" checked={st.done} onChange={(e) => ag.patchGoal(g.id, (x) => ({ ...x, steps: x.steps.map((y, j) => (j === i ? { ...y, done: e.target.checked } : y)) }))} />
                                  <span>{st.text}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                        {g.doneWhen.length > 0 && (
                          <>
                            <div className="gm-sub">Done when</div>
                            <ul className="gm-checks">
                              {g.doneWhen.map((d, i) => {
                                const c = g.checks.find((x) => x.text === d)
                                return (
                                  <li key={i} className={c ? (c.pass ? 'pass' : 'fail') : ''}>
                                    <span className="gm-tick">{c ? (c.pass ? '✓' : '✗') : '○'}</span>
                                    <span>
                                      {d}
                                      {c?.evidence ? <span className="muted small"> · {c.evidence}</span> : null}
                                    </span>
                                  </li>
                                )
                              })}
                            </ul>
                          </>
                        )}
                      </details>
                    )}
                    <div className="gm-actions">
                      <button className="btn ghost sm" onClick={() => ag.patchGoal(g.id, () => null)}>
                        <ITrash size={12} /> Remove
                      </button>
                      <span className="grow" />
                      {g.status !== 'done' && (
                        <button className="btn primary" disabled={busy || g.runs >= g.maxRuns} onClick={() => (close(), ag.runGoal(g.id))}>
                          {g.steps.length ? 'Continue' : 'Ask for a plan'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              {form ? (
                <div className="gm-form">
                  <div className="gm-form-title">New goal</div>
                  <label>
                    <span>Outcome</span>
                    <input autoFocus value={form.outcome} placeholder="Get cohort.xlsx ready for modelling" maxLength={200} onChange={(e) => setForm({ ...form, outcome: e.target.value })} />
                  </label>
                  <label>
                    <span>Done when <em>one check per line</em></span>
                    <textarea rows={3} value={form.doneWhen} placeholder={'No duplicate rows\nDates are in one format'} onChange={(e) => setForm({ ...form, doneWhen: e.target.value })} />
                  </label>
                  <div className="gm-two">
                    <label>
                      <span>Constraints <em>optional</em></span>
                      <input value={form.constraints} placeholder="Work on a copy" maxLength={300} onChange={(e) => setForm({ ...form, constraints: e.target.value })} />
                    </label>
                    <label>
                      <span>Deadline <em>optional</em></span>
                      <input type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
                    </label>
                  </div>
                  <div className="gm-actions">
                    <span className="grow" />
                    <button className="btn ghost" onClick={() => setForm(null)}>
                      Cancel
                    </button>
                    <button className="btn primary" disabled={!form.outcome.trim()} onClick={addGoal}>
                      Add goal
                    </button>
                  </div>
                </div>
              ) : (
                <button className="gm-add" onClick={() => setForm({ outcome: '', doneWhen: '', constraints: '', deadline: '' })}>
                  <IPlus size={14} /> New goal
                </button>
              )}
            </>
          )}
          {tab === 'memory' && (
            <>
              <p className="gm-intro">Plain notes your agents keep between sessions. An agent suggests a note and nothing is used until you keep it. Memory never holds data values, IDs or secrets.</p>
              {proposed.length > 0 && (
                <section>
                  <div className="gm-sec">What I learned <span className="gm-count hot">{proposed.length}</span></div>
                  {proposed.map((n) => (
                    <div key={n.id} className="gm-note proposed">
                      <div className="gm-note-main">
                        <div className="gm-note-text">
                          {n.title && <b>{n.title}. </b>}
                          {n.text}
                        </div>
                        <div className="gm-meta">
                          {nameOf(n.agentId)} · {n.kind === 'playbook' ? 'playbook' : 'note'} · seen {n.seen}×
                        </div>
                      </div>
                      <button className="btn primary sm" onClick={() => ag.patchNote(n.id, (x) => ({ ...x, status: 'kept' }))}>
                        Keep
                      </button>
                      <button className="btn ghost sm" onClick={() => ag.patchNote(n.id, () => null)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </section>
              )}
              <section>
                <div className="gm-sec">Kept {kept.length > 0 && <span className="gm-count">{kept.length}</span>}</div>
                {kept.length === 0 && (
                  <div className="gm-empty">
                    <div className="gm-empty-title">Nothing kept yet</div>
                    <div className="muted small">Add a note yourself, or keep what an agent suggests.</div>
                  </div>
                )}
                {kept.map((n) => (
                  <div key={n.id} className="gm-note">
                    <div className="gm-note-main">
                      <div className="gm-note-text">
                        {n.title && <b>{n.title}. </b>}
                        {n.text}
                      </div>
                      <div className="gm-meta">
                        {nameOf(n.agentId)} · {n.kind === 'playbook' ? 'playbook' : 'note'} · {new Date(n.at).toLocaleDateString()}
                      </div>
                    </div>
                    <button className="icon-btn" title="Delete this note" onClick={() => ag.patchNote(n.id, () => null)}>
                      <ITrash size={13} />
                    </button>
                  </div>
                ))}
              </section>
              {adding ? (
                <div className="gm-form">
                  <div className="gm-form-title">Add for {nameOf(project.activeAgent ?? 'main')}</div>
                  <div className="gm-seg">
                    <button className={kind === 'fact' ? 'on' : ''} onClick={() => setKind('fact')}>
                      Note
                    </button>
                    <button className={kind === 'playbook' ? 'on' : ''} onClick={() => setKind('playbook')}>
                      Playbook
                    </button>
                  </div>
                  {kind === 'playbook' && <input value={title} placeholder="Title, e.g. How we clean the sample sheet" maxLength={80} onChange={(e) => setTitle(e.target.value)} />}
                  <textarea rows={2} autoFocus value={note} maxLength={300} placeholder={kind === 'fact' ? 'Column "rev" is net revenue in THB. Never edit column A.' : 'The steps, in a sentence or two'} onChange={(e) => setNote(e.target.value)} />
                  <div className="gm-actions">
                    <span className="grow" />
                    <button className="btn ghost" onClick={() => setAdding(false)}>
                      Cancel
                    </button>
                    <button className="btn primary" disabled={!note.trim()} onClick={() => (ag.addNote(note, kind, title), setNote(''), setTitle(''), setAdding(false))}>
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <button className="gm-add" onClick={() => setAdding(true)}>
                  <IPlus size={14} /> Add a note or playbook
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** Asks before a saved agent is deleted, and says which projects are affected. */
function DeleteSavedAgent({ agent, usage, cancel, confirm }: { agent: SavedAgent; usage: (id: string) => Promise<{ delete: { id: string; name: string }[]; detach: { id: string; name: string }[] }>; cancel: () => void; confirm: () => void }): JSX.Element {
  const [u, setU] = useState<{ delete: { id: string; name: string }[]; detach: { id: string; name: string }[] } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    usage(agent.id).then(setU).catch(() => setU({ delete: [], detach: [] }))
  }, [agent.id, usage])
  const list = (xs: { id: string; name: string }[]): string => xs.slice(0, 6).map((x) => `“${x.name}”`).join(', ') + (xs.length > 6 ? ` and ${xs.length - 6} more` : '')
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div className="modal ag-del">
        <div className="modal-title">Delete {agent.look.name}?</div>
        {!u ? (
          <p className="muted">Checking where it is used…</p>
        ) : u.delete.length === 0 && u.detach.length === 0 ? (
          <p>No project uses this agent. It is only removed from your saved agents.</p>
        ) : (
          <>
            {u.delete.length > 0 && (
              <div className="ag-del-warn">
                <b>
                  {u.delete.length} project{u.delete.length > 1 ? 's' : ''} will be deleted
                </b>
                <div>They have only this agent: {list(u.delete)}. Their conversations, changes list and notes are removed.</div>
              </div>
            )}
            {u.detach.length > 0 && (
              <p>
                <b>
                  Taken out of {u.detach.length} project{u.detach.length > 1 ? 's' : ''}:
                </b>{' '}
                {list(u.detach)}. Those keep their other agents.
              </p>
            )}
          </>
        )}
        <p className="muted small">Your Excel and CSV files are never deleted. This cannot be undone.</p>
        <div className="row end">
          <button className="btn ghost" onClick={cancel}>
            Cancel
          </button>
          <button className="btn danger" disabled={!u || busy} onClick={() => (setBusy(true), confirm())}>
            {u && u.delete.length ? `Delete agent and ${u.delete.length} project${u.delete.length > 1 ? 's' : ''}` : 'Delete agent'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

/** Custom agents you built before: reuse one, or build a new one. */
function SavedChooser({ library, back, remove, usage, reuse, build }: { library: SavedAgent[]; back: () => void; remove: (id: string) => Promise<void>; usage: (id: string) => Promise<{ delete: { id: string; name: string }[]; detach: { id: string; name: string }[] }>; reuse: (s: SavedAgent) => void; build: () => void }): JSX.Element {
  const [del, setDel] = useState<SavedAgent | null>(null)
  return (
    <div className="page ag-page">
      <button className="back-link" onClick={back}>
        <span className="back-chev">
          <IChevron size={12} />
        </span>
        All agents
      </button>
      <div className="page-head">
        <div>
          <h1>Your custom agents</h1>
          <p className="muted">Agents you built or saved before. Pick one to use it in a new project, or build a new one. Changes you save to a saved agent apply in every project that uses it.</p>
        </div>
      </div>
      <div className="ag-grid">
        <button className="ag-card ag-card-new" onClick={build}>
          <div className="ag-card-top">
            <span className="ag-new-plus">
              <IPlus size={22} />
            </span>
            <div>
              <div className="ag-card-name">Build a new one</div>
              <div className="ag-card-title">Custom agent</div>
            </div>
          </div>
          <div className="ag-card-blurb">Describe the job and the rules in plain words.</div>
        </button>
        {library.map((s) => (
          <div key={s.id} className="ag-card ag-card-lib" style={{ ['--ag' as string]: AGENT_COLORS[s.look.color]?.main, ['--ag-soft' as string]: AGENT_COLORS[s.look.color]?.soft }}>
            <button className="ag-lib-main" onClick={() => reuse(s)}>
              <div className="ag-card-top">
                <AgentAvatar role={s.look.role} color={s.look.color} avatar={s.look.avatar} size={52} />
                <div>
                  <div className="ag-card-name">{s.look.name}</div>
                  <div className="ag-card-title">{lookTitle(s.look)}</div>
                </div>
              </div>
              <div className="ag-card-blurb">{s.look.job?.trim() || roleInfo(s.look.role).blurb}</div>
              <div className="ag-card-foot">
                <span className="ag-chip">{AUTONOMY_LABEL[s.autonomy].label}</span>
              </div>
            </button>
            <button className="icon-btn ag-lib-del" title="Delete this saved agent" onClick={() => setDel(s)}>
              <ITrash size={13} />
            </button>
          </div>
        ))}
      </div>
      {del && <DeleteSavedAgent agent={del} usage={usage} cancel={() => setDel(null)} confirm={async () => { const id = del.id; setDel(null); await remove(id) }} />}
    </div>
  )
}

function MentionIcon({ m, size }: { m: Mentionable; size: number }): JSX.Element {
  if (m.kind === 'agent' && m.agent) return <AgentAvatar role={m.agent.look.role} color={m.agent.look.color} avatar={m.agent.look.avatar} size={size} />
  const Icon = IFile
  return <span className={`ag-micon ${m.kind}`}><Icon size={Math.round(size * 0.62)} /></span>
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
        <AgentAvatar role={look.role} color={look.color} avatar={look.avatar} size={96} state={p.state ?? 'idle'} />
        <div>
          <div className="ag-preview-name">{look.name.trim() || info.defaultName}</div>
          <div className="ag-card-title">{lookTitle(look)} · AI agent</div>
        </div>
      </div>
      <label className="fld">
        <span>Name</span>
        <input value={look.name} maxLength={30} placeholder={info.defaultName} onChange={(e) => p.setLook({ ...look, name: e.target.value })} />
        <small className="muted">Shown in the chat and the project. Reports also say "{lookTitle(look)} agent". The name is not sent to the AI.</small>
      </label>
      {look.role === 'custom' && (
        <div className="fld">
          <span>Character</span>
          <div className="ag-avatars" role="radiogroup" aria-label="Character">
            {AVATAR_CHOICES.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={(look.avatar ?? 'robot') === a.id} className={(look.avatar ?? 'robot') === a.id ? 'on' : ''} title={a.label} onClick={() => p.setLook({ ...look, avatar: a.id })}>
                <AgentAvatar role="custom" avatar={a.id} color={look.color} size={46} />
                <span>{a.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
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
            <span>Role</span>
            <input value={look.title ?? ''} maxLength={40} placeholder="e.g. Invoice checker, Lab assistant" onChange={(e) => p.setLook({ ...look, title: e.target.value })} />
            <small className="muted">Any role you like. It replaces the "Custom agent" tag next to the name. It is only a label and is not sent to the AI.</small>
          </label>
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

function Setup(p: Props & { role: AgentRole; saved?: SavedAgent | null; back: () => void }): JSX.Element {
  const info = roleInfo(p.role)
  const [look, setLook] = useState<AgentLook>(p.saved ? { ...p.saved.look, libraryId: p.saved.id } : { role: p.role, name: info.defaultName, color: info.color, tone: 'friendly' })
  const [autonomy, setAutonomy] = useState<Autonomy>(p.saved ? p.saved.autonomy : info.autonomy)
  const [project, setProject] = useState('')
  const [files, setFiles] = useState<ProjectFile[]>([])
  const [creating, setCreating] = useState(false)
  const attach = useAttach(async (picks) => {
    const added = await api.attachAgentFiles(picks)
    setFiles((cur) => [...cur.filter((f) => !added.some((a) => a.table === f.table)), ...added])
  }, p.notify)
  const defaultName = files.length ? baseName(files[0].path).replace(/\.[^.]+$/, '') : `${info.title} project`
  /** Keep a custom agent for later, without starting a project. */
  const saveOnly = async (): Promise<void> => {
    setCreating(true)
    try {
      const made = { ...look, name: look.name.trim() || info.defaultName }
      await p.ag.saveToLibrary(made, autonomy)
      p.notify(`${made.name} is saved. Find it under Custom agent whenever you need it.`)
      p.back()
    } finally {
      setCreating(false)
    }
  }
  const create = async (): Promise<void> => {
    setCreating(true)
    try {
      const made = { ...look, name: look.name.trim() || info.defaultName }
      // A custom agent is kept in your saved agents so you can reuse it in any project.
      const lib = made.role === 'custom' ? await p.ag.saveToLibrary(made, autonomy) : null
      await p.ag.create(lib ? lib.look : made, autonomy, files, project.trim() || defaultName)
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
            {look.role === 'custom' && (
              <button className="btn" onClick={saveOnly} disabled={creating || !(look.job ?? '').trim()} title="Keep this agent in your saved agents without starting a project">
                Only save for later
              </button>
            )}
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
                  <td className="muted mono">{r.before !== undefined && r.before !== '' ? <Formula text={String(r.before)} /> : dash(r.before)}</td>
                  <td className="mono">
                    <Diff before={r.before} after={r.after} />
                  </td>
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
  const [addMenu, setAddMenu] = useState(false)
  // Linked folders are shown as one row; their files open only when you ask.
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set())
  const toggleFolder = (k: string): void => setOpenFolders((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const [goalsOpen, setGoalsOpen] = useState(false)
  const [newGroup, setNewGroup] = useState<string | null>(null)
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
  // Everything that can be mentioned with @: agents, files, sheets, folders and columns of this project.
  const tok = (x: string): string => x.trim().replace(/\s+/g, '_')
  const catalog = useMemo(() => {
    const out: Mentionable[] = []
    for (const a of agents) out.push({ kind: 'agent', token: handleOf(a.look), label: a.look.name.trim() || roleInfo(a.look.role).defaultName, sub: lookTitle(a.look), agent: a })
    for (const f of project.files) {
      out.push({ kind: 'file', token: tok(baseName(f.path) + (f.sheet ? `:${f.sheet}` : '')), label: baseName(f.path) + (f.sheet ? ` · ${f.sheet}` : ''), sub: 'file', ai: `the file "${baseName(f.path)}"${f.sheet ? `, sheet "${f.sheet}"` : ''} (table ${f.table})` })
    }
    // Same token twice (two sheets named alike): keep the first.
    const seen = new Set<string>()
    return out.filter((m) => !seen.has(m.kind + m.token.toLowerCase()) && seen.add(m.kind + m.token.toLowerCase()))
  }, [agents, project.files])
  const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const mention = /(^|\s)@([^\s@]*)$/.exec(q)
  const mentionOpts = mention
    ? catalog
        .filter((m) => m.token.toLowerCase().includes(mention[2].toLowerCase()))
        .sort((a, b) => Number(b.token.toLowerCase().startsWith(mention[2].toLowerCase())) - Number(a.token.toLowerCase().startsWith(mention[2].toLowerCase())) || order[a.kind] - order[b.kind])
        .slice(0, 8)
    : []
  const [mentionAt, setMentionAt] = useState(0)
  const pickMention = (m: Mentionable): void => {
    if (!mention) return
    setQ(q.slice(0, mention.index + mention[1].length) + '@' + m.token + ' ')
    input.current?.focus()
  }
  // The mentions in the text, shown as chips that can be removed.
  const chips = useMemo(() => {
    const found: Mentionable[] = []
    for (const m of q.matchAll(/(^|\s)@([^\s@]+)(?=\s)/g)) {
      const hit = catalog.find((c) => c.token.toLowerCase() === m[2].toLowerCase())
      if (hit && !found.includes(hit)) found.push(hit)
    }
    return found
  }, [q, catalog])
  const dropChip = (m: Mentionable): void => setQ((t) => t.replace(new RegExp(`(^|\\s)@${esc(m.token)}(?=\\s|$)`, 'ig'), ' ').replace(/\s{2,}/g, ' ').trimStart())
  const send = (text: string): void => {
    let t = text.trim()
    if (!t || busy || !provider) return
    // Every mention found in the message. The first agent mentioned gets the message; the others are shown to it as part of the text.
    const used: Mentionable[] = []
    for (const m of t.matchAll(/(^|\s)@([^\s@]+)(?=\s|$)/g)) {
      const hit = catalog.find((c) => c.token.toLowerCase() === m[2].toLowerCase())
      if (hit && !used.includes(hit)) used.push(hit)
    }
    const team = parseTeam(t, agents)
    if (team.ids.length > 1) {
      const files = used.filter((u) => u.kind !== 'agent').map((u) => u.ai!)
      if (team.skipped.length) p.notify(`Up to ${MAX_TEAM} agents answer one message. The others were left out.`)
      setQ('')
      pinned.current = true
      ag.sendTeam(t, team, files.length ? `\n\n[The user mentioned with @: ${files.join('; ')}. This is only names and structure, not data.]` : undefined)
      return
    }
    const firstAgent = used.find((u) => u.kind === 'agent')
    const to = firstAgent?.agent?.id
    if (firstAgent) {
      t = t.replace(new RegExp(`(^|\\s)@${esc(firstAgent.token)}(?=\\s|$)`, 'i'), ' ').replace(/\s+/g, ' ').trim()
      if (!t) return
    }
    const refs = used.filter((u) => u !== firstAgent).map((u) => (u.kind === 'agent' ? `another agent in this project, ${u.label} (${u.sub})` : u.ai!))
    setQ('')
    pinned.current = true
    ag.send(t, to, refs.length ? `\n\n[The user mentioned with @: ${refs.join('; ')}. This is only names and structure, not data.]` : undefined)
  }

  const called = parseTeam(q, agents)
  const pic = picOf(project)

  const lastPlan = [...project.items].reverse().find((x) => x.kind === 'plan')?.id
  const lastApplied = useMemo(() => {
    const m = new Map<string, string>()
    for (const x of project.proposals) if (x.status === 'applied' && x.original && x.resultPath === x.file) m.set(x.file, x.id)
    return m
  }, [project.proposals])
  const empty = project.items.length === 0
  const vars = { ['--ag' as string]: col.main, ['--ag-soft' as string]: col.soft }

  // The files panel: folders made in the project, then linked folders, then loose files.
  const sections: { key: string; title: string | null; path?: string; folder?: ProjectFolder; files: ProjectFile[] }[] = []
  for (const g of project.groups ?? []) sections.push({ key: `g:${g}`, title: g, files: project.files.filter((f) => f.group === g) })
  for (const fo of project.folders ?? []) sections.push({ key: `f:${fo.path}`, title: baseName(fo.path), path: fo.path, folder: fo, files: project.files.filter((f) => f.folder === fo.path && !f.group) })
  const loose = project.files.filter((f) => !f.group && !f.folder)
  if (loose.length || !sections.length) sections.push({ key: 'loose', title: sections.length ? 'Other files' : null, files: loose })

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
                  title={on ? `${nm} · ${lookTitle(a.look)} · AI agent. Click for settings` : `Talk to ${nm}`}
                >
                  <AgentAvatar role={a.look.role} color={a.look.color} avatar={a.look.avatar} size={22} state={on ? state : 'idle'} />
                  <span className="ag-who-text">
                    <b>{nm}</b>
                  </span>
                  {agents.length > 1 && (
                    <span
                      className={`ag-pic ${pic?.id === a.id ? 'on' : ''}`}
                      role="button"
                      aria-pressed={pic?.id === a.id}
                      title={pic?.id === a.id ? `${nm} is the PIC: writes the final answer when several agents are called` : `Make ${nm} the PIC`}
                      onClick={(e) => {
                        e.stopPropagation()
                        ag.setPic(a.id)
                      }}
                    >
                      PIC
                    </span>
                  )}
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
                <AgentAvatar role={look.role} color={look.color} avatar={look.avatar} size={104} state={state} />
                <h1 className="hero-title">Hi, I'm {agentName}</h1>
                <p className="hero-sub">
                  Your {lookTitle(look).toLowerCase()} agent. {info.blurb} I show every step, and I never change your files without asking.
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
                    {project.files.filter((f) => !f.folder).map((f) => (
                      <div key={f.table} className="ag-file">
                        <ITable size={14} />
                        <span className="ag-file-name" title={f.path}>{shortName(baseName(f.path), 40)}</span>
                        {f.sheet && <span className="ag-chip">{shortName(f.sheet, 16)}</span>}
                      </div>
                    ))}
                    {(project.folders ?? []).map((fo) => (
                      <div key={fo.path} className="ag-file" title={fo.path}>
                        <IFolder size={14} />
                        <span className="ag-file-name">{shortName(baseName(fo.path), 30)}</span>
                        <span className="ag-chip">{project.files.filter((f) => f.folder === fo.path).length} files · {fo.access === 'read' ? 'read only' : 'read & write'}</span>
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
                          {agents.length > 1 && it.agentId && <span className="ag-to">to {lookOf(it.agentId).name.trim() || roleInfo(lookOf(it.agentId).role).defaultName}</span>}
                          {it.text}
                        </div>
                      )
                    case 'assistant': {
                      const v = visibleText(it.text ?? '', it.streaming)
                      const speaker = lookOf(it.agentId).name.trim() || roleInfo(lookOf(it.agentId).role).defaultName
                      // A contributor's note stays folded; only the PIC's answer is shown open.
                      if (it.team === 'part')
                        return v.text.trim() ? (
                          <details key={it.id} className="ag-part">
                            <summary>
                              <AgentAvatar role={lookOf(it.agentId).role} color={lookOf(it.agentId).color} avatar={lookOf(it.agentId).avatar} size={18} />
                              {speaker}'s note
                            </summary>
                            <Markdown text={v.text} />
                          </details>
                        ) : null
                      return (
                        <div key={it.id} className="msg-ai ag-msg">
                          <AgentAvatar role={lookOf(it.agentId).role} color={lookOf(it.agentId).color} avatar={lookOf(it.agentId).avatar} size={26} />
                          <div className="ag-msg-body">
                            {it.team === 'final' && <div className="ag-final">{speaker} · final answer</div>}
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
                      return it.team === 'part' ? null : <ReceiptChip key={it.id} r={it.receipt!} />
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
            {chips.length > 0 && (
              <div className="ag-mchips">
                {chips.map((m) => (
                  <span key={m.kind + m.token} className={`ag-mchip ${m.kind}`} title={m.sub}>
                    <MentionIcon m={m} size={14} />
                    {m.token}
                    <button type="button" aria-label={`Remove ${m.token}`} onClick={() => dropChip(m)}>
                      <IClose size={10} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {called.ids.length > 1 && (
              <div className="ag-team-hint">
                {called.ids.length} agents will answer {called.inOrder ? 'in order' : 'one by one'}, then {called.leadId ? handleOf(agentById(project, called.leadId).look) : pic ? handleOf(pic.look) : 'the PIC'} writes the final answer ({called.ids.length + 1} AI runs).
              </div>
            )}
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
                {mentionOpts.map((m, i) => (
                  <button key={m.kind + m.token + i} type="button" role="option" aria-selected={i === mentionAt % mentionOpts.length} className={i === mentionAt % mentionOpts.length ? 'on' : ''} onMouseDown={(e) => (e.preventDefault(), pickMention(m))}>
                    <MentionIcon m={m} size={22} />
                    <b>{m.token}</b>
                    <span className="muted small">{m.sub}</span>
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
              <AgentModelPicker
                settings={p.settings}
                value={act.look.model}
                onChange={(m) => ag.patch((x) => patchAgent(x, act.id, (a) => ({ ...a, look: { ...a.look, model: m } })))}
                usage={ag.usage[`${project.id}:${act.id}`] ?? null}
                goProviders={p.goProviders}
                goModels={p.goModels}
              />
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
            <span className="side-add-wrap">
              <button className="side-add-icon" onClick={() => setAddMenu((v) => !v)} title="Add files or a folder" disabled={attach.busy}>
                <IPlus size={14} />
              </button>
              {addMenu && (
                <div className="side-menu" onMouseLeave={() => setAddMenu(false)}>
                  <button onClick={() => (setAddMenu(false), attach.start())}>Attach files…</button>
                  <button onClick={() => (setAddMenu(false), ag.addFolder('read'))}>Add a folder (read only)…</button>
                  <button onClick={() => (setAddMenu(false), ag.addFolder('write'))}>Add a folder (read and write)…</button>
                  <button onClick={() => (setAddMenu(false), setNewGroup(''))}>New folder in this project</button>
                </div>
              )}
            </span>
          </div>
          {newGroup !== null && (
            <form className="ag-newgroup" onSubmit={(e) => (e.preventDefault(), ag.addGroup(newGroup), setNewGroup(null))}>
              <input autoFocus placeholder="Folder name, e.g. raw or reports" value={newGroup} maxLength={40} onChange={(e) => setNewGroup(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNewGroup(null)} />
              <button className="btn primary" type="submit" disabled={!newGroup.trim()}>
                Add
              </button>
            </form>
          )}
          {project.files.length === 0 && !(project.groups ?? []).length && <div className="side-empty">No files yet</div>}
          {ag.folderBusy && (
            <div className="ag-folder-busy">
              <span className="spinner sm" /> {ag.folderBusy}
            </div>
          )}
          {sections.map((sec) => {
            const collapsible = sec.title !== null
            const isOpen = !collapsible || openFolders.has(sec.key)
            return (
            <div key={sec.key} className="ag-folder">
              {sec.title !== null && (
                <div className="ag-folder-head" title={sec.path}>
                  <button className={`ag-fold-toggle ${isOpen ? 'open' : ''}`} onClick={() => toggleFolder(sec.key)} aria-expanded={isOpen} title={isOpen ? 'Hide the files' : 'Show the files'}>
                    <IChevron size={11} />
                    <IFolder size={13} />
                    <span className="ag-fold-name">{sec.title}</span>
                    <span className="ag-fold-count">{sec.files.length}</span>
                  </button>
                  {sec.folder && (
                    <>
                      <button className={`ag-access ${sec.folder.access}`} title={sec.folder.access === 'read' ? 'Read only: the agent never changes files here. Click to allow changes (each one still needs your approval).' : 'Read and write: changes need your approval and keep a snapshot. Click to make it read only.'} onClick={() => ag.setFolderAccess(sec.folder!.path, sec.folder!.access === 'read' ? 'write' : 'read')}>
                        {sec.folder.access === 'read' ? 'Read only' : 'Read & write'}
                      </button>
                      <button className="icon-btn" title="Look for new or removed files" onClick={() => ag.rescanFolder(sec.folder!.path)}>
                        <IRefresh size={12} />
                      </button>
                      <button className="icon-btn" title="Remove the folder from the project (nothing is deleted)" onClick={() => ag.removeFolder(sec.folder!.path)}>
                        <IClose size={12} />
                      </button>
                    </>
                  )}
                </div>
              )}
              {isOpen && sec.files.length === 0 && sec.title !== null && <div className="side-empty small">Empty</div>}
              {isOpen && sec.files.map((f) => {
                const t = ag.info?.tables.find((x) => x.table === f.table)
                return (
                  <div key={f.table} className="ag-sidefile">
                    <ITable size={14} />
                    <div className="grow">
                      <div className="ag-file-name" title={`${f.path}${f.sheet ? ` · ${f.sheet}` : ''}`}>
                        {shortName(baseName(f.path), 26)}
                      </div>
                      <div className="muted small">
                        {f.sheet ? `${shortName(f.sheet, 14)} · ` : ''}
                        {t?.missing ? 'File not found' : t ? `${t.rows.toLocaleString()} rows · ${t.kind === 'xlsx' ? 'Excel' : t.kind === 'csv' ? 'CSV' : 'other'}` : 'Reading…'}
                      </div>
                      {t && t.kind === 'xlsx' && !t.headerOk && !t.missing && <div className="ag-sidewarn">Header not in row 1: the agent will not write cells here.</div>}
                      {t && t.risky.filter((r) => r !== 'existing formulas').length > 0 && <div className="ag-sidewarn">Has {t.risky.filter((r) => r !== 'existing formulas').join(', ')}: changes go to a copy.</div>}
                      {(project.groups ?? []).length > 0 && (
                        <select className="ag-move" value={f.group ?? ''} title="Move to a folder in this project" onChange={(e) => ag.moveFile(f.table, e.target.value || undefined)}>
                          <option value="">No project folder</option>
                          {(project.groups ?? []).map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <button className="icon-btn" title="Remove from project (the file is not touched)" onClick={() => ag.removeFile(f.table)}>
                      <IClose size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
            )
          })}

          <button className="btn ag-goals-btn" onClick={() => setGoalsOpen(true)}>
            <IShield size={13} /> Goals and memory
            {(project.memory ?? []).some((n) => n.status === 'proposed') && <span className="ag-badge">{(project.memory ?? []).filter((n) => n.status === 'proposed').length}</span>}
          </button>
          {(project.goals ?? []).filter((g) => g.status !== 'done').map((g) => (
            <div key={g.id} className="ag-goal-mini" onClick={() => setGoalsOpen(true)}>
              <span className={`ag-dot ${g.status === 'blocked' ? 'failed' : g.status === 'active' ? 'applied' : 'proposed'}`} />
              <span className="grow">{g.outcome}</span>
              <span className="muted small">
                {g.steps.filter((s) => s.done).length}/{g.steps.length || '?'}
              </span>
            </div>
          ))}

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

      {editing && <EditAgent saveToLibrary={ag.saveToLibrary} project={project} agent={act} close={() => setEditing(false)} patch={ag.patch} removeAgent={() => (ag.removeAgent(act.id), setEditing(false))} busy={busy} />}
      {goalsOpen && <GoalsMemory project={project} ag={ag} agents={agents} close={() => setGoalsOpen(false)} busy={busy} />}
      {projSettings && <ProjectSettings project={project} close={() => setProjSettings(false)} rename={(n) => ag.patch((x) => ({ ...x, name: n }))} remove={() => ag.remove(project.id)} busy={busy} />}
      {adding && <AddAgent library={ag.library} saveOnly={async (l, a) => { await ag.saveToLibrary(l, a); p.notify(`${l.name} is saved. Find it under Custom agent whenever you need it.`); setAdding(false) }} close={() => setAdding(false)} add={async (l, a) => { const k = l.role === 'custom' && !l.libraryId ? (await ag.saveToLibrary(l, a)).look : l; ag.addAgent(k, a); setAdding(false) }} />}
      {attach.dialog}
    </div>
  )
}

function EditAgent({ project, agent, close, patch, removeAgent, busy, saveToLibrary }: { saveToLibrary: (look: AgentLook, autonomy: Autonomy) => Promise<SavedAgent>; project: AgentProject; agent: ProjectAgent; close: () => void; patch: (fn: (p: AgentProject) => AgentProject) => void; removeAgent: () => void; busy: boolean }): JSX.Element {
  const [look, setLook] = useState(agent.look)
  const [autonomy, setAutonomy] = useState(agent.autonomy)
  const [delAgent, setDelAgent] = useState(false)
  const [savedMsg, setSavedMsg] = useState(false)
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
            <button
              className="btn ghost"
              title="Keep this agent (name, look, job, rules, model, approval level) to use in any project"
              onClick={async () => {
                const s = await saveToLibrary({ ...look, name: look.name.trim() || roleInfo(look.role).defaultName }, autonomy)
                setLook((l) => ({ ...l, libraryId: s.id }))
                setSavedMsg(true)
              }}
            >
              {savedMsg ? 'Saved to my library' : look.libraryId ? 'Update my library copy' : 'Save to my library'}
            </button>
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
function AddAgent({ close, add, library, saveOnly }: { close: () => void; add: (look: AgentLook, autonomy: Autonomy) => void | Promise<void>; saveOnly: (look: AgentLook, autonomy: Autonomy) => void | Promise<void>; library: SavedAgent[] }): JSX.Element {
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
              {library.length > 0 && (
                <>
                  <div className="ag-sec-sm">My agents</div>
                  <div className="ag-pick-list">
                    {library.map((s) => (
                      <button key={s.id} className="ag-pick" onClick={() => add({ ...s.look, libraryId: s.id }, s.autonomy)} style={{ ['--ag' as string]: AGENT_COLORS[s.look.color]?.main }}>
                        <AgentAvatar role={s.look.role} color={s.look.color} avatar={s.look.avatar} size={40} />
                        <span>
                          <b>{s.look.name}</b>
                          <small className="muted">{lookTitle(s.look)} · saved</small>
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="ag-sec-sm">Templates</div>
                </>
              )}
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
                {look.role === 'custom' && (
                  <button className="btn" disabled={!(look.job ?? '').trim()} onClick={() => saveOnly({ ...look, name: look.name.trim() || info.defaultName }, autonomy)} title="Keep this agent in your saved agents without adding it to this project">
                    Only save for later
                  </button>
                )}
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
