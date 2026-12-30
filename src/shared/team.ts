import { agentsOf, roleInfo, type AgentProject, type AgentRole, type ProjectAgent } from './agents'

/**
 * Several agents in one message. Every agent mentioned takes part, one after another, and the PIC
 * (person in charge) writes the one final answer. The PIC is chosen once for a project and only the
 * user changes it.
 */

export const MAX_TEAM = 3

export interface TeamPlan {
  /** The agents mentioned, in the order of the message. */
  ids: string[]
  /** "then" wording: each agent starts from the one before. Otherwise each answers on its own. */
  inOrder: boolean
  /** Set by "@Name lead", for this message only. */
  leadId?: string
  /** Mentioned but left out because of the limit. */
  skipped: string[]
}

export const handleOf = (a: ProjectAgent): string => (a.look.name.trim() || roleInfo(a.look.role).defaultName).replace(/\s+/g, '')

export function parseTeam(text: string, agents: ProjectAgent[]): TeamPlan {
  const byHandle = new Map(agents.map((a) => [handleOf(a).toLowerCase(), a.id]))
  const found: string[] = []
  let leadId: string | undefined
  for (const m of text.matchAll(/(^|\s)@([^\s@,.;:!?]+)(\s+leads?\b)?/g)) {
    const id = byHandle.get(m[2].toLowerCase())
    if (!id) continue
    if (m[3]) leadId = id
    if (!found.includes(id)) found.push(id)
  }
  const ids = found.slice(0, MAX_TEAM)
  return { ids, inOrder: /\b(then|after that|afterwards|followed by|next)\b/i.test(text), leadId, skipped: found.slice(MAX_TEAM) }
}

const JOB: [AgentRole, RegExp][] = [
  ['scientist', /\b(predict|prediction|model|classif|regression|forecast|machine learning|train|auc)\w*/gi],
  ['bioinfo', /\b(gene|genom|sequenc|transcript|variant|rna|dna|omics|protein)\w*/gi],
  ['researcher', /\b(literature|paper|study|method|hypothes|research|protocol|source|reference)\w*/gi],
  ['helper', /\b(clean|formula|spreadsheet|format|duplicate|sheet|column|sum|fix)\w*/gi],
  ['analyst', /\b(chart|graph|dashboard|summar|report|trend|average|count|compare)\w*/gi]
]

/** The role that fits what the project mostly does, from its name, goals, files and the user's messages. */
export function suggestPic(p: AgentProject, extra = ''): string {
  const all = agentsOf(p)
  const text = [p.name, ...(p.goals ?? []).map((g) => g.outcome), ...p.files.map((f) => f.path.split(/[\\/]/).pop() ?? ''), ...p.items.filter((i) => i.kind === 'user').map((i) => i.text ?? ''), extra]
    .join(' ')
    .replace(/@\S+/g, ' ')
  const ranked = JOB.map(([role, re]) => ({ role, n: text.match(re)?.length ?? 0 })).sort((a, b) => b.n - a.n)
  for (const r of ranked) {
    if (!r.n) break
    const a = all.find((x) => x.look.role === r.role)
    if (a) return a.id
  }
  return all[0].id
}

/** The project's PIC: the one the user or the app chose, if that agent is still here. */
export const picOf = (p: AgentProject): ProjectAgent | undefined => agentsOf(p).find((a) => a.id === p.pic)
