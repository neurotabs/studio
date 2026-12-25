import { useCallback, useEffect, useRef, useState } from 'react'
import { agentById, patchAgent, type AgentLook, type AgentProject, type AgentProjectMeta, type Autonomy, type ProjectEvent, type ProjectFile, type ProjectInfo, type Proposal } from '@shared/agents'
import type { Cell, ChatItem } from '@shared/types'
import { api, errText, uid } from './api'

/** Apply one streamed event to an agent project (the same events as an analysis, plus changes and plans). */
function applyEvent(p: AgentProject, e: ProjectEvent): AgentProject {
  const items = p.items
  switch (e.type) {
    case 'text-start':
      return { ...p, items: [...items, { id: e.id, kind: 'assistant', text: '', streaming: true, agentId: p.workingAgent }] }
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
    case 'receipt':
      return { ...p, items: [...items, { id: uid(), kind: 'receipt', receipt: e.receipt }] }
    case 'note':
      return { ...p, items: [...items, { id: uid(), kind: 'note', text: e.text }] }
    case 'error':
      return { ...p, items: [...items, { id: uid(), kind: 'error', text: e.message }] }
    case 'done':
      return {
        ...p,
        items: items.map((x) => (x.streaming ? { ...x, streaming: false } : x)),
        // A change nobody answered (the run was stopped) is dropped.
        proposals: p.proposals.map((x) => (x.status === 'proposed' ? { ...x, status: 'rejected' as const } : x)),
        workingAgent: undefined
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
  send: (text: string, agentId?: string) => Promise<void>
  approvePlan: () => Promise<void>
  stop: () => void
  selectAgent: (id: string) => void
  addAgent: (look: AgentLook, autonomy: Autonomy) => void
  removeAgent: (id: string) => void
  decide: (proposalId: string, approve: boolean) => void
  undo: (p: Proposal) => Promise<void>
  addFiles: (picks: { path: string; sheets?: string[] }[]) => Promise<void>
  removeFile: (table: string) => void
}

/** All state of the Agent mode: the project list, the open project, and the runs in progress. */
export function useAgents(notify: (t: string) => void): AgentsApi {
  const [metas, setMetas] = useState<AgentProjectMeta[]>([])
  const [projects, setProjects] = useState<Record<string, AgentProject>>({})
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [infos, setInfos] = useState<Record<string, ProjectInfo>>({})
  const [running, setRunning] = useState<Record<string, string>>({})
  const dirty = useRef(new Set<string>())
  const projectsRef = useRef(projects)
  projectsRef.current = projects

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
        if (event.type === 'status') setRunning((r) => ({ ...r, [projectId]: event.text }))
        else if (event.type === 'done')
          setRunning((r) => {
            const { [projectId]: _, ...rest } = r
            return rest
          })
        update(projectId, (p) => ({ ...applyEvent(p, event), updatedAt: new Date().toISOString() }))
      }),
    [update]
  )

  const loadInfo = useCallback(async (p: AgentProject) => {
    try {
      const info = await api.prepareAgentProject(p.files)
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
    async (id: string, text: string, phase: 'plan' | 'run', agentId: string): Promise<void> => {
      const p0 = projectsRef.current[id]
      if (!p0) return
      const withUser: AgentProject = {
        ...p0,
        planPending: false,
        workingAgent: agentId,
        activeAgent: agentId,
        turns: p0.turns + 1,
        updatedAt: new Date().toISOString(),
        items: [...p0.items, { id: uid(), kind: 'user', text, agentId }]
      }
      update(id, () => withUser)
      setRunning((r) => ({ ...r, [id]: 'Starting' }))
      try {
        await api.runAgentProject(withUser, text, phase, agentId)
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
    async (text: string, agentId?: string): Promise<void> => {
      if (!currentId) return
      const p = projectsRef.current[currentId]
      if (!p) return
      // Plan first: every new message is a new task, which starts with a plan the user approves (or changes by replying).
      const a = agentById(p, agentId ?? p.activeAgent)
      await run(currentId, text, a.autonomy === 'plan' ? 'plan' : 'run', a.id)
    },
    [currentId, run]
  )

  const approvePlan = useCallback(async (): Promise<void> => {
    const p = currentId ? projectsRef.current[currentId] : undefined
    if (currentId && p) await run(currentId, 'Plan approved. Carry it out, one step at a time.', 'run', agentById(p, p.activeAgent).id)
  }, [currentId, run])

  const stop = useCallback(() => {
    if (currentId) api.cancelAgentProject(currentId)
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

  const current = currentId ? projects[currentId] ?? null : null
  return {
    metas,
    current,
    currentId,
    picking,
    info: currentId ? infos[currentId] ?? null : null,
    status: currentId ? running[currentId] ?? null : null,
    runningIds: new Set(Object.keys(running)),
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
    removeFile
  }
}
