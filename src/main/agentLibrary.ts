import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { agentsOf, type AgentProject, type SavedAgent } from '../shared/agents'
import { allProjects, deleteProject, saveProject } from './agentProjects'
import { dataDir } from './store'

/** The user's own agents, kept on this computer next to the app's other data. */
const file = (): string => join(dataDir(), 'agent-library.json')

export function listLibrary(): SavedAgent[] {
  try {
    if (!existsSync(file())) return []
    const x = JSON.parse(readFileSync(file(), 'utf-8'))
    return Array.isArray(x) ? x : []
  } catch {
    return []
  }
}

export function saveToLibrary(a: SavedAgent): SavedAgent[] {
  if (!/^[\w-]{4,64}$/.test(a.id)) throw new Error('Bad agent id')
  const list = listLibrary().filter((x) => x.id !== a.id)
  list.unshift({ ...a, look: { ...a.look, libraryId: a.id }, savedAt: new Date().toISOString() })
  writeFileSync(file(), JSON.stringify(list.slice(0, 50)), 'utf-8')
  return list
}

export function removeFromLibrary(id: string): SavedAgent[] {
  const list = listLibrary().filter((x) => x.id !== id)
  writeFileSync(file(), JSON.stringify(list), 'utf-8')
  return list
}

export interface LibraryUsage {
  /** Projects that only have this agent: they are deleted with it. */
  delete: { id: string; name: string }[]
  /** Projects that have other agents too: only this agent leaves them. */
  detach: { id: string; name: string }[]
}

const uses = (p: AgentProject, libId: string): boolean => agentsOf(p).some((a) => a.look.libraryId === libId)

/** Where a saved agent is used, so the user can be told before it is deleted. */
export function libraryUsage(libId: string): LibraryUsage {
  const out: LibraryUsage = { delete: [], detach: [] }
  for (const p of allProjects()) {
    if (!uses(p, libId)) continue
    const only = agentsOf(p).every((a) => a.look.libraryId === libId)
    ;(only ? out.delete : out.detach).push({ id: p.id, name: p.name })
  }
  return out
}

/** Delete a saved agent everywhere: projects made only of it are deleted, in the others the agent is taken out. */
export function deleteSavedAgent(libId: string, beforeDelete: (projectId: string) => void): { library: SavedAgent[]; deleted: string[]; changed: string[] } {
  const deleted: string[] = []
  const changed: string[] = []
  for (const p of allProjects()) {
    if (!uses(p, libId)) continue
    const all = agentsOf(p)
    if (all.every((a) => a.look.libraryId === libId)) {
      beforeDelete(p.id)
      deleteProject(p.id)
      deleted.push(p.id)
      continue
    }
    const keep = all.filter((a) => a.look.libraryId !== libId)
    const [first, ...rest] = keep
    // The first agent that is left takes the main place when the main one was removed.
    const next: AgentProject = {
      ...p,
      look: first.look,
      autonomy: first.autonomy,
      extraAgents: rest,
      activeAgent: p.activeAgent && keep.some((a) => a.id === p.activeAgent) ? p.activeAgent : undefined,
      workingAgent: undefined
    }
    saveProject(next)
    changed.push(p.id)
  }
  return { library: removeFromLibrary(libId), deleted, changed }
}
