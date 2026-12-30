import { useCallback, useEffect, useRef, useState } from 'react'
import type { ModelUsage, Settings } from '@shared/types'
import { effectiveLocality } from '@shared/catalog'
import { handleOf, picOf, suggestPic, type TeamPlan } from '@shared/team'
import { visibleText } from './visibleText'
import type { Goal, MemoryNote, SavedAgent } from '@shared/agents'
import { agentById, agentsOf, patchAgent, type ProjectAgent, type AgentLook, type AgentProject, type AgentProjectMeta, type Autonomy, type ProjectEvent, type ProjectFile, type ProjectInfo, type Proposal } from '@shared/agents'
import type { Cell, ChatItem } from '@shared/types'
import { api, errText, uid } from './api'

/** Apply one streamed event to an agent project (the same events as an analysis, plus changes and plans). */
function applyEvent(p: AgentProject, e: ProjectEvent): AgentProject {
  const items = p.items
  switch (e.type) {
    case 'text-start':
      return { ...p, items: [...items, { id: e.id, kind: 'assistant', text: '', streaming: true, agentId: p.workingAgent, team: p.workingTeam }] }
    case 'delta':
      return { ...p, items: items.map((x) => (x.id === e.id ? { ...x, text: (x.text ?? '') + e.text } : x)) }
    case 'text-end':
      return { ...p, items: e.text ? items.map((x) => (x.id === e.id ? { ...x, text: e.text, streaming: false } : x)) : items.filter((x) => x.id !== e.id) }
    case 'cell': {
      const i = p.cells.findIndex((c) => c.id === e.cell.id)
      const cells: Cell[] = i < 0 ? [...p.cells, e.cell] : p.cells.map((c) => (c.id === e.cell.id ? e.cell : c))
      const withStep: ChatItem[] = items.some((x) => x.cellId === e.cell.id) ? items : [...items, { id: uid(), kind: 'step', cellId: e.cell.id }]
      return { ...p, cells, items: withStep }
    }
    case 'proposal':
      return { ...p, proposals: [...p.proposals, e.proposal], items: [...items, { id: uid(), kind: 'proposal', proposalId: e.proposal.id, agentId: p.workingAgent }] }
    case 'proposal-update':
      return { ...p, proposals: p.proposals.map((x) => (x.id === e.proposal.id ? e.proposal : x)) }
    case 'plan-ready':
      return { ...p, planPending: true, items: [...items, { id: uid(), kind: 'plan', agentId: p.workingAgent }] }
    case 'memory':
      return { ...p, memory: [...(p.memory ?? []).filter((n) => n.id !== e.note.id), e.note] }
    case 'goal':
      return { ...p, goals: (p.goals ?? []).map((g) => (g.id === e.goal.id ? e.goal : g)) }
    case 'receipt':
      return { ...p, items: [...items, { id: uid(), kind: 'receipt', receipt: e.receipt, team: p.workingTeam }] }
    case 'note':
      // In a team, the same remark from every agent is shown once.
      if (p.workingTeam && items.some((x) => x.kind === 'note' && x.text === e.text)) return p
      return { ...p, items: [...items, { id: uid(), kind: 'note', text: e.text }] }
    case 'error':
      return { ...p, items: [...items, { id: uid(), kind: 'error', text: e.message }] }
    case 'done':
      return {
        ...p,
        items: items.map((x) => (x.streaming ? { ...x, streaming: false } : x)),
        // A change nobody answered (the run was stopped) is dropped.
        proposals: p.proposals.map((x) => (x.status === 'proposed' ? { ...x, status: 'rejected' as const } : x)),
        workingAgent: undefined,
        workingTeam: undefined
      }
    default:
      return p
  }
}

export const makeTitle = (q: string): string => {
  const t = q.replace(/\s+/g, ' ').trim()
  return t.length <= 40 ? t : t.slice(0, 40).replace(/\s+\S*$/, '') + '…'
}

export interface AgentsApi {
  metas: AgentProjectMeta[]
  current: AgentProject | null
  currentId: string | null
  /** The "choose an agent" screen is open. */
  picking: boolean
  info: ProjectInfo | null
  status: string | null
  runningIds: Set<string>
  startPicking: () => void
  cancelPicking: () => void
  create: (look: AgentLook, autonomy: Autonomy, files: ProjectFile[], name: string) => Promise<void>
  open: (id: string) => Promise<void>
  remove: (id: string) => Promise<void>
  patch: (fn: (p: AgentProject) => AgentProject) => void
  send: (text: string, agentId?: string, aiExtra?: string) => Promise<void>
  /** Several agents, one after another, then the PIC's final answer. */
  sendTeam: (text: string, plan: TeamPlan, aiExtra?: string) => Promise<void>
  setPic: (agentId: string) => void
  approvePlan: () => Promise<void>
  stop: () => void
  selectAgent: (id: string) => void
  addAgent: (look: AgentLook, autonomy: Autonomy) => void
  removeAgent: (id: string) => void
  decide: (proposalId: string, approve: boolean) => void
  undo: (p: Proposal) => Promise<void>
  addFiles: (picks: { path: string; sheets?: string[] }[]) => Promise<void>
  removeFile: (table: string) => void
  /**
   * Add files to any project (not only the open one) and open it. With `join`, an agent of that role
   * is selected, and added first if the project has none.
   */
  addFilesTo: (id: string, files: ProjectFile[], join?: { look: AgentLook; autonomy: Autonomy }) => Promise<void>
  /** Link a whole folder (read-only or read and write). Resolves to a message to show, if any. */
  addFolder: (access: 'read' | 'write') => Promise<void>
  setFolderAccess: (path: string, access: 'read' | 'write') => void
  removeFolder: (path: string) => void
  rescanFolder: (path: string) => Promise<void>
  /** Set while a folder is being read, with the text to show. */
  folderBusy: string | null
  addGroup: (name: string) => void
  moveFile: (table: string, group: string | undefined) => void
  addGoal: (g: { outcome: string; doneWhen: string[]; constraints: string; deadline?: string }) => string | undefined
  patchGoal: (id: string, fn: (g: Goal) => Goal | null) => void
  runGoal: (id: string) => Promise<void>
  patchNote: (id: string, fn: (n: MemoryNote) => MemoryNote | null) => void
  addNote: (text: string, kind: 'fact' | 'playbook', title?: string) => void
  usage: Record<string, ModelUsage>
  library: SavedAgent[]
  saveToLibrary: (look: AgentLook, autonomy: Autonomy) => Promise<SavedAgent>
  /** Delete a saved agent. Projects made only of it are deleted; elsewhere it is taken out. */
  removeFromLibrary: (id: string) => Promise<void>
  libraryUsage: (id: string) => Promise<{ delete: { id: string; name: string }[]; detach: { id: string; name: string }[] }>
}

/** All state of the Agent mode: the project list, the open project, and the runs in progress. */
export function useAgents(notify: (t: string) => void, settings?: Settings | null): AgentsApi {
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const [metas, setMetas] = useState<AgentProjectMeta[]>([])
  const [projects, setProjects] = useState<Record<string, AgentProject>>({})
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [infos, setInfos] = useState<Record<string, ProjectInfo>>({})
  const [running, setRunning] = useState<Record<string, string>>({})
  // Last usage the provider reported, per project and agent. Never saved.
  const [library, setLibrary] = useState<SavedAgent[]>([])
  const libraryRef = useRef(library)
  libraryRef.current = library
  useEffect(() => {
    api.agentLibrary().then(setLibrary).catch(() => {})
  }, [])
  const saveToLibrary = useCallback(async (look: AgentLook, autonomy: Autonomy): Promise<SavedAgent> => {
    const id = look.libraryId ?? `lib-${Date.now().toString(36)}-${uid()}`
    const a: SavedAgent = { id, look: { ...look, libraryId: id }, autonomy, savedAt: new Date().toISOString() }
    setLibrary(await api.saveAgentToLibrary(a))
    return a
  }, [])
  const [usage, setUsage] = useState<Record<string, ModelUsage>>({})
  const dirty = useRef(new Set<string>())
  const projectsRef = useRef(projects)
  projectsRef.current = projects
  /** Projects where a team is working; false once the user pressed stop. */
  const teams = useRef(new Map<string, boolean>())

  const update = useCallback((id: string, fn: (p: AgentProject) => AgentProject) => {
    setProjects((all) => {
      if (!all[id]) return all
      dirty.current.add(id)
      return { ...all, [id]: fn(all[id]) }
    })
  }, [])

  const refreshList = useCallback(async () => setMetas(await api.listAgentProjects()), [])

  useEffect(() => {
    refreshList().catch(() => {})
  }, [refreshList])

  // Autosave changed projects (debounced).
  useEffect(() => {
    const t = window.setTimeout(async () => {
      const ids = [...dirty.current]
      dirty.current.clear()
      for (const id of ids) {
        const p = projectsRef.current[id]
        if (p) await api.saveAgentProject({ ...p, items: p.items.map((x) => (x.streaming ? { ...x, streaming: false } : x)) })
      }
      if (ids.length) refreshList().catch(() => {})
    }, 500)
    return () => window.clearTimeout(t)
  }, [projects, refreshList])

  useEffect(
    () =>
      api.onProjectEvent(({ projectId, event }) => {
        if (event.type === 'usage') setUsage((u) => ({ ...u, [`${projectId}:${projectsRef.current[projectId]?.workingAgent ?? 'main'}`]: event.usage }))
        if (event.type === 'status') setRunning((r) => ({ ...r, [projectId]: event.text }))
        else if (event.type === 'done')
          setRunning((r) => {
            // Between two agents of a team the project is still busy.
            if (teams.current.has(projectId)) return r
            const { [projectId]: _, ...rest } = r
            return rest
          })
        update(projectId, (p) => ({ ...applyEvent(p, event), updatedAt: new Date().toISOString() }))
      }),
    [update]
  )

  const loadInfo = useCallback(async (p: AgentProject) => {
    try {
      const info = await api.prepareAgentProject({ id: p.id, files: p.files, folders: p.folders })
      setInfos((m) => ({ ...m, [p.id]: info }))
      const missing = info.tables.filter((t) => t.missing).map((t) => t.table)
      if (missing.length) notify(`Could not find the file for ${missing.join(', ')}. It may have moved.`)
    } catch (e) {
      notify(`Could not open the project files: ${errText(e)}`)
    }
  }, [notify])

  const open = useCallback(
    async (id: string): Promise<void> => {
      setPicking(false)
      let p: AgentProject | null | undefined = projectsRef.current[id]
      if (!p) {
        p = await api.getAgentProject(id)
        if (!p) {
          notify('That project could not be opened.')
          refreshList().catch(() => {})
          return
        }
        const loaded = p
        setProjects((all) => ({ ...all, [id]: loaded }))
      }
      // Agents that came from the library follow the saved version (edit once, applies everywhere).
      const lib = libraryRef.current
      if (lib.length && agentsOf(p).some((a) => a.look.libraryId && lib.some((s) => s.id === a.look.libraryId))) {
        const synced = agentsOf(p).reduce<AgentProject>((proj, a) => {
          const s = lib.find((x) => x.id === a.look.libraryId)
          return s ? patchAgent(proj, a.id, (cur) => ({ ...cur, look: { ...s.look, libraryId: s.id }, autonomy: s.autonomy })) : proj
        }, p)
        setProjects((all) => ({ ...all, [id]: synced }))
        dirty.current.add(id)
        p = synced
      }
      setCurrentId(id)
      loadInfo(p)
    },
    [loadInfo, notify, refreshList]
  )

  const create = useCallback(
    async (look: AgentLook, autonomy: Autonomy, files: ProjectFile[], name: string): Promise<void> => {
      const now = new Date().toISOString()
      const p: AgentProject = {
        id: `a-${Date.now().toString(36)}-${uid()}`,
        name: name.trim() || 'New project',
        look,
        autonomy,
        files,
        items: [],
        cells: [],
        proposals: [],
        createdAt: now,
        updatedAt: now,
        turns: 0
      }
      await api.saveAgentProject(p)
      setProjects((all) => ({ ...all, [p.id]: p }))
      setCurrentId(p.id)
      setPicking(false)
      refreshList().catch(() => {})
      if (files.length) loadInfo(p)
    },
    [loadInfo, refreshList]
  )

  const addFilesTo = useCallback(
    async (id: string, files: ProjectFile[], join?: { look: AgentLook; autonomy: Autonomy }): Promise<void> => {
      const p = projectsRef.current[id] ?? (await api.getAgentProject(id))
      if (!p) throw new Error('That project could not be opened.')
      const taken = new Set(p.files.map((f) => f.table))
      const fresh = files.map((f) => {
        let table = f.table
        for (let n = 2; taken.has(table); n++) table = `${f.table}_${n}`
        taken.add(table)
        return { ...f, table }
      })
      let next: AgentProject = { ...p, files: [...p.files, ...fresh], updatedAt: new Date().toISOString() }
      if (join) {
        const there = agentsOf(next).find((a) => a.look.role === join.look.role)
        if (there) next = { ...next, activeAgent: there.id }
        else if (agentsOf(next).length >= 5) notify(`This project already has five agents, so ${join.look.name} was not added.`)
        else {
          const agentId = `ag-${uid()}`
          next = { ...next, activeAgent: agentId, extraAgents: [...(next.extraAgents ?? []), { id: agentId, ...join }] }
          notify(`${join.look.name} joined ${next.name}.`)
        }
      }
      await api.saveAgentProject(next)
      setProjects((all) => ({ ...all, [id]: next }))
      setPicking(false)
      setCurrentId(id)
      refreshList().catch(() => {})
      await loadInfo(next)
    },
    [loadInfo, notify, refreshList]
  )

  const removeFromLibrary = useCallback(
    async (id: string): Promise<void> => {
      const r = await api.removeAgentFromLibrary(id)
      setLibrary(r.library)
      const gone = new Set(r.deleted)
      const stale = new Set([...r.deleted, ...r.changed])
      for (const x of stale) dirty.current.delete(x)
      setProjects((all) => Object.fromEntries(Object.entries(all).filter(([k]) => !stale.has(k))))
      setRunning((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !gone.has(k))))
      setCurrentId((c) => (c && gone.has(c) ? null : c))
      setMetas(await api.listAgentProjects())
      if (currentId && r.changed.includes(currentId)) await open(currentId)
      if (r.deleted.length || r.changed.length) notify(`Agent deleted. ${r.deleted.length ? `${r.deleted.length} project${r.deleted.length > 1 ? 's' : ''} removed with it. ` : ''}${r.changed.length ? `Taken out of ${r.changed.length} project${r.changed.length > 1 ? 's' : ''}.` : ''}`.trim())
    },
    [notify, currentId, open]
  )
  const libraryUsage = useCallback((id: string) => api.agentLibraryUsage(id), [])

  const remove = useCallback(
    async (id: string): Promise<void> => {
      setMetas(await api.deleteAgentProject(id))
      setProjects((all) => {
        const { [id]: _, ...rest } = all
        return rest
      })
      setRunning((r) => {
        const { [id]: _, ...rest } = r
        return rest
      })
      setCurrentId((c) => (c === id ? null : c))
    },
    []
  )

  const patch = useCallback((fn: (p: AgentProject) => AgentProject) => currentId && update(currentId, fn), [currentId, update])

  const run = useCallback(
    async (id: string, text: string, phase: 'plan' | 'run', agentId: string, aiExtra?: string, team?: { role: 'part' | 'final'; note?: string; first: boolean }): Promise<void> => {
      const p0 = projectsRef.current[id]
      if (!p0) return
      const withUser: AgentProject = {
        ...p0,
        planPending: false,
        workingAgent: agentId,
        workingTeam: team?.role,
        activeAgent: team ? p0.activeAgent : agentId,
        turns: p0.turns + (team && !team.first ? 0 : 1),
        updatedAt: new Date().toISOString(),
        items: [
          ...p0.items,
          ...(!team || team.first ? [{ id: uid(), kind: 'user' as const, text, agentId: team ? undefined : agentId }] : []),
          ...(team?.note ? [{ id: uid(), kind: 'note' as const, text: team.note }] : [])
        ]
      }
      // The PIC may have been set a moment ago and not yet be in p0.
      update(id, (cur) => ({ ...withUser, pic: cur.pic ?? withUser.pic }))
      setRunning((r) => ({ ...r, [id]: 'Starting' }))
      try {
        // In a team nobody stops to plan; a plan-first agent asks before every change instead.
        const sent = team ? patchAgent(withUser, agentId, (a) => ({ ...a, autonomy: a.autonomy === 'plan' ? 'ask' : a.autonomy })) : withUser
        await api.runAgentProject(sent, aiExtra ? text + aiExtra : text, phase, agentId)
      } catch (e) {
        update(id, (p) => ({ ...p, items: [...p.items, { id: uid(), kind: 'error', text: errText(e) }] }))
        setRunning((r) => {
          const { [id]: _, ...rest } = r
          return rest
        })
      }
    },
    [update]
  )

  const send = useCallback(
    async (text: string, agentId?: string, aiExtra?: string): Promise<void> => {
      if (!currentId) return
      const p = projectsRef.current[currentId]
      if (!p) return
      // Plan first: every new message is a new task, which starts with a plan the user approves (or changes by replying).
      const a = agentById(p, agentId ?? p.activeAgent)
      await run(currentId, text, a.autonomy === 'plan' ? 'plan' : 'run', a.id, aiExtra)
    },
    [currentId, run]
  )

  const sendTeam = useCallback(
    async (text: string, plan: TeamPlan, aiExtra?: string): Promise<void> => {
      const id = currentId
      const start = id ? projectsRef.current[id] : undefined
      if (!id || !start || teams.current.has(id)) return
      const pic = picOf(start)?.id ?? suggestPic(start, text)
      if (!picOf(start)) update(id, (p) => ({ ...p, pic }))
      const lead = plan.leadId ?? pic
      const who = (agentId: string): ProjectAgent => agentById(projectsRef.current[id] ?? start, agentId)
      const nameOf = (agentId: string): string => handleOf(who(agentId))
      const isLocal = (agentId: string): boolean => {
        const m = who(agentId).look.model
        const prov = settingsRef.current?.providers.find((x) => x.id === (m?.providerId ?? settingsRef.current?.activeProviderId))
        return !!prov && effectiveLocality(prov, m?.model ?? prov.model) === 'local'
      }
      const results: { agentId: string; text: string }[] = []
      /** What earlier agents said, for the next one. A local model's words may quote rows, so a cloud model never gets them. */
      const shared = (to: string): string =>
        results
          .map((r) => `${nameOf(r.agentId)}: ${isLocal(r.agentId) && !isLocal(to) ? '(not passed on: written by a model on this computer, and yours runs in the cloud)' : r.text}`)
          .join('\n\n')
      /** Let React apply the last events before reading the project again. */
      const settle = (): Promise<void> => new Promise((res) => setTimeout(res, 120))
      const step = async (agentId: string, brief: string, role: 'part' | 'final', note: string, first: boolean): Promise<void> => {
        const before = new Set(projectsRef.current[id]?.items.map((x) => x.id))
        await run(id, text, 'run', agentId, `${aiExtra ?? ''}\n\n${brief}`, { role, note, first })
        await settle()
        const said = (projectsRef.current[id]?.items ?? [])
          .filter((x) => !before.has(x.id) && x.kind === 'assistant')
          .map((x) => visibleText(x.text ?? '').text.trim())
          .filter(Boolean)
          .join('\n')
        if (role === 'part') results.push({ agentId, text: said.slice(-1500) || '(no answer)' })
      }
      teams.current.set(id, true)
      const names = plan.ids.map(nameOf).join(', ')
      try {
        for (let i = 0; i < plan.ids.length; i++) {
          if (!teams.current.get(id)) return
          const a = plan.ids[i]
          const before = plan.inOrder && results.length ? `\nResults so far:\n${shared(a)}` : ''
          const brief = `[Team task. You are ${nameOf(a)}, agent ${i + 1} of ${plan.ids.length} called in this message (${names}). ${plan.inOrder ? 'They work in order: do only the part meant for you, starting from the results so far.' : 'Each answers on its own: give your own view from your role.'} Report briefly; ${nameOf(lead)} will write the final answer.${before}]`
          await step(a, brief, 'part', `${nameOf(a)} is working (${i + 1} of ${plan.ids.length}${i === 0 ? `, ${nameOf(lead)} answers at the end` : ''}).`, i === 0)
        }
        if (!teams.current.get(id)) return
        const brief = `[You are the PIC (person in charge) of this team task. Write the one final answer the user reads. Use the results below, remove repeats, say plainly where the agents disagreed and which view you chose and why, and list any change still waiting for the user's approval. Do not run code or change files.\n${shared(lead)}]`
        await step(lead, brief, 'final', `${nameOf(lead)} is writing the final answer.`, false)
      } finally {
        teams.current.delete(id)
        setRunning((r) => {
          const { [id]: _, ...rest } = r
          return rest
        })
      }
    },
    [currentId, run, update]
  )

  const setPic = useCallback((agentId: string) => currentId && update(currentId, (p) => ({ ...p, pic: agentId })), [currentId, update])

  const approvePlan = useCallback(async (): Promise<void> => {
    const p = currentId ? projectsRef.current[currentId] : undefined
    if (currentId && p) await run(currentId, 'Plan approved. Carry it out, one step at a time.', 'run', agentById(p, p.activeAgent).id)
  }, [currentId, run])

  const stop = useCallback(() => {
    if (!currentId) return
    if (teams.current.has(currentId)) teams.current.set(currentId, false)
    api.cancelAgentProject(currentId)
  }, [currentId])

  const selectAgent = useCallback((id: string) => currentId && update(currentId, (p) => ({ ...p, activeAgent: id })), [currentId, update])

  const addAgent = useCallback(
    (look: AgentLook, autonomy: Autonomy) => {
      if (!currentId) return
      const id = `ag-${uid()}`
      update(currentId, (p) => ({ ...p, activeAgent: id, extraAgents: [...(p.extraAgents ?? []), { id, look, autonomy }] }))
    },
    [currentId, update]
  )

  const removeAgent = useCallback(
    (id: string) => {
      if (!currentId || id === 'main') return
      update(currentId, (p) => ({ ...p, activeAgent: p.activeAgent === id ? undefined : p.activeAgent, extraAgents: (p.extraAgents ?? []).filter((a) => a.id !== id) }))
    },
    [currentId, update]
  )

  const decide = useCallback((proposalId: string, approve: boolean) => {
    api.decideProposal(proposalId, approve)
  }, [])

  const undo = useCallback(
    async (prop: Proposal): Promise<void> => {
      if (!currentId) return
      try {
        const done = await api.undoProposal(currentId, prop)
        update(currentId, (p) => ({ ...p, proposals: p.proposals.map((x) => (x.id === done.id ? done : x)) }))
        const p = projectsRef.current[currentId]
        if (p) loadInfo(p)
        notify(done.resultPath && done.resultPath !== done.file ? 'Removed the file that change created.' : 'Put the file back as it was before that change.')
      } catch (e) {
        notify(`Could not undo: ${errText(e)}`)
      }
    },
    [currentId, loadInfo, notify, update]
  )

  const addFiles = useCallback(
    async (picks: { path: string; sheets?: string[] }[]): Promise<void> => {
      if (!currentId || !picks.length) return
      try {
        const files = await api.attachAgentFiles(picks)
        update(currentId, (p) => ({ ...p, files: [...p.files.filter((f) => !files.some((n) => n.table === f.table)), ...files] }))
        const p = projectsRef.current[currentId]
        if (p) loadInfo({ ...p, files: [...p.files, ...files] })
      } catch (e) {
        notify(`Could not attach: ${errText(e)}`)
      }
    },
    [currentId, loadInfo, notify, update]
  )

  const removeFile = useCallback(
    (table: string) => {
      if (!currentId) return
      update(currentId, (p) => ({ ...p, files: p.files.filter((f) => f.table !== table) }))
      const p = projectsRef.current[currentId]
      if (p) loadInfo({ ...p, files: p.files.filter((f) => f.table !== table) })
    },
    [currentId, loadInfo, update]
  )

  const [folderBusy, setFolderBusy] = useState<string | null>(null)
  const addFolder = useCallback(
    async (access: 'read' | 'write'): Promise<void> => {
      if (!currentId) return
      try {
        const picked = await api.pickAgentFolder()
        if (!picked) return
        setFolderBusy(`Reading ${picked.path.split(/[\\/]/).pop()} (${picked.count} file${picked.count === 1 ? '' : 's'})…`)
        const files = await api.attachAgentFolder(picked.path, access)
        update(currentId, (p) => ({
          ...p,
          folders: [...(p.folders ?? []).filter((f) => f.path !== picked.path), { path: picked.path, access }],
          files: [...p.files.filter((f) => !files.some((n) => n.table === f.table)), ...files]
        }))
        const p = projectsRef.current[currentId]
        if (p) await loadInfo({ ...p, folders: [...(p.folders ?? []), { path: picked.path, access }], files: [...p.files, ...files] })
        if (picked.count > files.length) notify(`Added ${files.length} tables from the folder.`)
      } catch (e) {
        notify(`Could not add the folder: ${errText(e)}`)
      } finally {
        setFolderBusy(null)
      }
    },
    [currentId, loadInfo, notify, update]
  )

  const setFolderAccess = useCallback(
    (path: string, access: 'read' | 'write') => {
      if (!currentId) return
      update(currentId, (p) => ({ ...p, folders: (p.folders ?? []).map((f) => (f.path === path ? { ...f, access } : f)) }))
      const p = projectsRef.current[currentId]
      if (p) loadInfo({ ...p, folders: (p.folders ?? []).map((f) => (f.path === path ? { ...f, access } : f)) })
    },
    [currentId, loadInfo, update]
  )

  const removeFolder = useCallback(
    (path: string) => {
      if (!currentId) return
      update(currentId, (p) => ({ ...p, folders: (p.folders ?? []).filter((f) => f.path !== path), files: p.files.filter((f) => f.folder !== path) }))
      const p = projectsRef.current[currentId]
      if (p) loadInfo({ ...p, folders: (p.folders ?? []).filter((f) => f.path !== path), files: p.files.filter((f) => f.folder !== path) })
    },
    [currentId, loadInfo, update]
  )

  // Look for files that appeared or disappeared in a linked folder, and say so instead of working on stale data.
  const rescanFolder = useCallback(
    async (path: string): Promise<void> => {
      if (!currentId) return
      const p = projectsRef.current[currentId]
      if (!p) return
      try {
        setFolderBusy('Looking for changes…')
        const found = new Set(await api.scanAgentFolder(path))
        const have = p.files.filter((f) => f.folder === path)
        const gone = have.filter((f) => !found.has(f.path)).length
        const fresh = [...found].filter((x) => !have.some((f) => f.path === x))
        if (!gone && !fresh.length) return void notify('The folder has not changed.')
        if (fresh.length) {
          const files = (await api.attachAgentFiles(fresh.map((x) => ({ path: x })))).map((f) => ({ ...f, folder: path }))
          update(currentId, (q) => ({ ...q, files: [...q.files, ...files] }))
          loadInfo({ ...p, files: [...p.files, ...files] })
        }
        notify(`${fresh.length ? `${fresh.length} new file${fresh.length > 1 ? 's' : ''} added. ` : ''}${gone ? `${gone} file${gone > 1 ? 's are' : ' is'} no longer in the folder (shown as not found).` : ''}`.trim())
      } catch (e) {
        notify(`Could not read the folder: ${errText(e)}`)
      } finally {
        setFolderBusy(null)
      }
    },
    [currentId, loadInfo, notify, update]
  )

  const addGroup = useCallback(
    (name: string) => {
      const n = name.trim().slice(0, 40)
      if (!currentId || !n) return
      update(currentId, (p) => ((p.groups ?? []).includes(n) ? p : { ...p, groups: [...(p.groups ?? []), n] }))
    },
    [currentId, update]
  )

  const moveFile = useCallback(
    (table: string, group: string | undefined) => {
      if (!currentId) return
      update(currentId, (p) => ({ ...p, files: p.files.map((f) => (f.table === table ? { ...f, group } : f)) }))
    },
    [currentId, update]
  )

  const addGoal = useCallback(
    (g: { outcome: string; doneWhen: string[]; constraints: string; deadline?: string }): string | undefined => {
      if (!currentId) return undefined
      const p = projectsRef.current[currentId]
      if (!p) return undefined
      const id = `g-${uid()}`
      const goal: Goal = { id, agentId: p.activeAgent ?? 'main', ...g, status: 'draft', steps: [], checks: [], log: [{ at: new Date().toISOString(), text: 'Goal created' }], runs: 0, maxRuns: 12, createdAt: new Date().toISOString() }
      update(currentId, (x) => ({ ...x, goals: [...(x.goals ?? []), goal] }))
      return id
    },
    [currentId, update]
  )

  const patchGoal = useCallback(
    (id: string, fn: (g: Goal) => Goal | null) => {
      if (!currentId) return
      update(currentId, (p) => ({ ...p, goals: (p.goals ?? []).flatMap((g) => (g.id === id ? [fn(g)].filter((x): x is Goal => x !== null) : [g])) }))
    },
    [currentId, update]
  )

  // One run of a goal: the first run asks the agent for a plan; later runs work through the checklist one step at a time.
  const runGoal = useCallback(
    async (goalId: string): Promise<void> => {
      if (!currentId) return
      const p0 = projectsRef.current[currentId]
      const goal = p0?.goals?.find((g) => g.id === goalId)
      if (!p0 || !goal) return
      if (goal.runs >= goal.maxRuns) return void notify('This goal used all its runs. Raise the limit or start a new goal.')
      const phase: 'plan' | 'step' = goal.steps.length ? 'step' : 'plan'
      const agentId = p0.extraAgents?.some((a) => a.id === goal.agentId) || goal.agentId === 'main' ? goal.agentId : 'main'
      const withUser: AgentProject = {
        ...p0,
        workingAgent: agentId,
        activeAgent: agentId,
        updatedAt: new Date().toISOString(),
        goals: (p0.goals ?? []).map((g) => (g.id === goalId ? { ...g, status: g.status === 'done' ? 'done' : phase === 'plan' ? 'draft' : 'active', question: undefined } : g)),
        items: [...p0.items, { id: uid(), kind: 'note', text: phase === 'plan' ? `Goal: "${goal.outcome}". Asking for a plan.` : `Goal: "${goal.outcome}". Working on the next step.` }]
      }
      update(currentId, () => withUser)
      setRunning((r) => ({ ...r, [currentId]: 'Starting' }))
      try {
        await api.runAgentProject(withUser, '', 'run', agentId, { goal: withUser.goals!.find((g) => g.id === goalId)!, phase })
      } catch (e) {
        update(currentId, (p) => ({ ...p, items: [...p.items, { id: uid(), kind: 'error', text: errText(e) }] }))
        setRunning((r) => {
          const { [currentId]: _, ...rest } = r
          return rest
        })
      }
    },
    [currentId, notify, update]
  )

  const patchNote = useCallback(
    (id: string, fn: (n: MemoryNote) => MemoryNote | null) => {
      if (!currentId) return
      update(currentId, (p) => ({ ...p, memory: (p.memory ?? []).flatMap((n) => (n.id === id ? [fn(n)].filter((x): x is MemoryNote => x !== null) : [n])) }))
    },
    [currentId, update]
  )

  const addNote = useCallback(
    (text: string, kind: 'fact' | 'playbook', title?: string) => {
      if (!currentId || !text.trim()) return
      update(currentId, (p) => ({ ...p, memory: [...(p.memory ?? []), { id: `m-${uid()}`, agentId: p.activeAgent ?? 'main', kind, title: title?.trim() || undefined, text: text.trim().slice(0, 300), at: new Date().toISOString(), status: 'kept', seen: 1 }] }))
    },
    [currentId, update]
  )

  const current = currentId ? projects[currentId] ?? null : null
  return {
    metas,
    current,
    currentId,
    picking,
    info: currentId ? infos[currentId] ?? null : null,
    status: currentId ? running[currentId] ?? null : null,
    runningIds: new Set(Object.keys(running)),
    usage,
    library,
    saveToLibrary,
    removeFromLibrary,
    libraryUsage,
    startPicking: () => setPicking(true),
    cancelPicking: () => setPicking(false),
    create,
    open,
    remove,
    patch,
    send,
    approvePlan,
    stop,
    selectAgent,
    addAgent,
    removeAgent,
    decide,
    undo,
    addFiles,
    addFilesTo, sendTeam, setPic, removeFile,
    addFolder,
    setFolderAccess,
    removeFolder,
    rescanFolder,
    folderBusy,
    addGroup,
    moveFile,
    addGoal,
    patchGoal,
    runGoal,
    patchNote,
    addNote
  }
}
