/**
 * Agents: a closed set of lab-role templates, each with a name, a look and a few settings.
 * The role decides the work; the look and the name never change what the agent may do.
 */

export type AgentRole = 'analyst' | 'scientist' | 'bioinfo' | 'researcher' | 'helper' | 'custom'

/** ask = ask before every write; ask-original = ask only before changing a file you attached; plan = agree a plan first, and still ask before changing a file you attached. */
export type Autonomy = 'ask' | 'ask-original' | 'plan'

export type Tone = 'short' | 'friendly' | 'formal'

/** The model one agent uses. Without it the agent uses the app's current model. */
export interface AgentModel {
  providerId: string
  model: string
  /** Only for providers that support it (Claude Code). */
  effort?: string
}

/** An agent saved in the user's own library, reusable in any project. Holds the agent only: no files, chat or memory of a project. */
export interface SavedAgent {
  id: string
  look: AgentLook
  autonomy: Autonomy
  savedAt: string
}

export interface AgentLook {
  /** Set when this agent came from, or was saved to, the user's library. */
  libraryId?: string
  /** This agent's own model; leave out to follow the app's model. */
  model?: AgentModel
  role: AgentRole
  /** The name the user gave this agent, shown in chat and reports. */
  name: string
  /** A key of AGENT_COLORS. */
  color: string
  /** Custom agents: the role the user gives the agent, shown instead of "Custom agent". Display only, never sent to the AI. */
  title?: string
  /** Custom agents: which character to show (robot, cat, fox, ...). */
  avatar?: string
  tone: Tone
  /** Custom agents: what the agent is for (one paragraph) and its rules (one per line). */
  job?: string
  rules?: string
}

export interface RoleInfo {
  role: AgentRole
  /** Job title, always shown next to the name so a reader knows what produced the work. */
  title: string
  defaultName: string
  blurb: string
  examples: string[]
  /** Cannot / does not do, shown on the card so the title does not promise too much. */
  limits: string
  autonomy: Autonomy
  color: string
  /** Added to the system prompt. */
  prompt: string
}

export const AGENT_COLORS: Record<string, { label: string; main: string; soft: string }> = {
  blue: { label: 'Blue', main: '#4d8cff', soft: 'rgba(77,140,255,0.16)' },
  teal: { label: 'Teal', main: '#27b5a4', soft: 'rgba(39,181,164,0.16)' },
  green: { label: 'Green', main: '#46c98b', soft: 'rgba(70,201,139,0.16)' },
  amber: { label: 'Amber', main: '#e8b25e', soft: 'rgba(232,178,94,0.18)' },
  orange: { label: 'Orange', main: '#f08a4b', soft: 'rgba(240,138,75,0.17)' },
  rose: { label: 'Rose', main: '#ec6f8f', soft: 'rgba(236,111,143,0.17)' },
  violet: { label: 'Violet', main: '#a78bfa', soft: 'rgba(167,139,250,0.17)' },
  slate: { label: 'Slate', main: '#8a97ab', soft: 'rgba(138,151,171,0.17)' }
}

export const ROLES: RoleInfo[] = [
  {
    role: 'analyst',
    title: 'Data Analyst',
    defaultName: 'Dash',
    blurb: 'Answers questions about your tables, adds sums and formulas, and makes summaries.',
    examples: ['Sum revenue by region', 'Add a margin column', 'Summarise this sheet'],
    limits: 'Does not model or predict. Asks before it changes any file.',
    autonomy: 'ask',
    color: 'blue',
    prompt:
      'Your job is the everyday analysis of tables: summaries, sums and group totals, filters, cleaning and formulas. Prefer a small, checked result over a long analysis. When a question is about one number, give that number first.'
  },
  {
    role: 'helper',
    title: 'Data Helper',
    defaultName: 'Tabs',
    blurb: 'Everyday chores on any table: formulas, cleaning, lookups, merging, reformatting.',
    examples: ['Fix the date format in column C', 'Remove duplicate rows', 'Merge these two sheets on ID'],
    limits: 'Works on one step at a time. Never changes the original without your approval.',
    autonomy: 'ask',
    color: 'amber',
    prompt:
      'Your job is practical spreadsheet work on any table (Excel, CSV, database exports): writing formulas, cleaning labels and dates, removing duplicates, lookups, merging and reformatting. Keep each change small and easy to check. When the request is unclear about WHICH column or sheet, ask one short question before touching anything.'
  },
  {
    role: 'scientist',
    title: 'Data Scientist',
    defaultName: 'Lamda',
    blurb: 'Prediction and machine learning, done without leakage and with honest numbers.',
    examples: ['Predict the outcome', 'Compare models', 'Which columns matter most?'],
    limits: 'Needs enough rows and events. Says so when a model is not better than a baseline.',
    autonomy: 'plan',
    color: 'violet',
    prompt:
      'Your job is prediction and machine learning with the careful recipe: define the outcome, check for leakage and identifiers, split first, fit preprocessing on the training rows only, compare with a simple baseline, score the test set once, explain, and report with 95% intervals. Use the nt.ds_* helpers (nt.ds_check, nt.ds_compare, nt.ds_explain, nt.ds_subgroups, nt.ds_report). Never tune on the test set. If the model is not clearly better than the baseline, say so.'
  },
  {
    role: 'bioinfo',
    title: 'Bioinformatics Assistant',
    defaultName: 'Gene',
    blurb: 'Gene, sample and omics-style tables: quality control, normalisation checks and summaries.',
    examples: ['Quality-check this expression table', 'Which samples look like outliers?', 'Summarise by sample group'],
    limits: 'Works on tables only. It cannot read raw sequence files such as FASTQ or BAM.',
    autonomy: 'plan',
    color: 'teal',
    prompt:
      'Your job is gene-, sample- and omics-style tables (expression matrices, counts, variant tables, sample sheets): quality control, library-size and missingness checks, outlier samples, batch or group summaries, and clear plots. Remember that genes are often rows and samples columns; check the orientation first. Say when a step needs a specialised tool (for example differential expression) that is not available here instead of faking it. You cannot read raw sequence files.'
  },
  {
    role: 'researcher',
    title: 'Research Assistant',
    defaultName: 'Sigmoid',
    blurb: 'Helps with the research loop around your data: study plan, methods text and what was actually run.',
    examples: ['Write the methods text for what we ran', 'Make an analysis plan', 'List what to report'],
    limits: 'No literature search yet. It does not invent references and cannot replace a scientist.',
    autonomy: 'plan',
    color: 'rose',
    prompt:
      'Your job is the research loop around the data: turn a question into an analysis plan written before looking at results, list the reporting checklist items that apply (STROBE, TRIPOD, CONSORT as relevant), and write methods text that describes only what was actually run in this project. You cannot search the literature here: never invent a reference, a citation or a DOI. Say clearly which statements are suggestions for the user to verify.'
  },
  {
    role: 'custom',
    title: 'Custom agent',
    defaultName: 'Agent',
    blurb: 'Describe the job in your own words, add rules, and pick what it may do.',
    examples: ['Check my sample sheets for errors', 'Prepare my weekly summary', 'Keep column A untouched'],
    limits: 'Is only as good as the job description. The safety rules stay locked.',
    autonomy: 'ask',
    color: 'slate',
    prompt: 'Your job and rules are given by the user below. Follow them, within the fixed rules.'
  }
]

export const roleInfo = (r: AgentRole): RoleInfo => ROLES.find((x) => x.role === r) ?? ROLES[0]

/** The role tag shown for an agent: what the user wrote for a custom agent, else the role's own title. */
export const lookTitle = (l: Pick<AgentLook, 'role' | 'title'>): string => (l.role === 'custom' && l.title?.trim() ? l.title.trim() : roleInfo(l.role).title)

export const AUTONOMY_LABEL: Record<Autonomy, { label: string; sub: string }> = {
  ask: { label: 'Ask before every change', sub: 'You approve each change, including new files.' },
  'ask-original': { label: 'Ask only for my files', sub: 'New files are made freely. Changes to a file you attached still need approval.' },
  plan: { label: 'Plan first', sub: 'It proposes a plan and waits. Changes to your files still need approval.' }
}

export const TONE_LABEL: Record<Tone, string> = { short: 'Short and plain', friendly: 'Friendly', formal: 'Formal' }

export const TONE_PROMPT: Record<Tone, string> = {
  short: 'Voice: short and plain. Few words, no filler. Never sound more certain than the evidence is.',
  friendly: 'Voice: warm and friendly, in plain language. Never sound more certain than the evidence is.',
  formal: 'Voice: formal and precise, as in a methods section. Never sound more certain than the evidence is.'
}

// ---------- projects ----------

/** A folder from this computer linked to a project. Tables inside are read in place. */
export interface ProjectFolder {
  path: string
  /** read: the agent never changes files here (results go to the project's output folder). write: changes still need approval and a snapshot. */
  access: 'read' | 'write'
}

export interface ProjectFile {
  /** The linked folder this file came from, if any. */
  folder?: string
  /** A folder inside the project (for example "raw" or "reports") the user put this file in. */
  group?: string
  path: string
  sheet?: string
  /** The name of the table in the kernel. */
  table: string
}

/** One change an agent proposes to make to a file. Holds a preview only, never the full table. */
export interface Proposal {
  id: string
  kind: 'cells' | 'column' | 'update' | 'newfile'
  title: string
  /** One plain sentence: what will change. */
  summary: string
  /** The file that would change (or be created). */
  file: string
  sheet?: string
  table?: string
  /** True when the change is to a file you attached; false for a new file. */
  original: boolean
  /** Will be saved as a copy instead of editing the original, and why. */
  copyReason?: string
  count: number
  /** A few rows of before and after, for the user to check. Shown on this computer only. */
  preview: { cell: string; before: string; after: string; expected?: string; ok?: boolean }[]
  /** Result of recomputing sampled formulas. */
  check?: { checked: number; matched: number; note: string }
  warnings: string[]
  status: 'proposed' | 'applied' | 'rejected' | 'undone' | 'failed'
  /** The file that holds the result (the copy, or the original). */
  resultPath?: string
  snapshot?: string
  error?: string
  at: string
}

/** One agent of a project. The first agent is stored in the project's own look and autonomy (id 'main'). */
export interface ProjectAgent {
  id: string
  look: AgentLook
  autonomy: Autonomy
}

/** Something an agent remembers between sessions, in plain words. Kept as a note the user can read, edit and delete. Never rows, patients, keys or secrets. */
export interface MemoryNote {
  id: string
  agentId: string
  kind: 'fact' | 'playbook'
  /** Playbooks have a short title ("How we clean the sample sheet"). */
  title?: string
  text: string
  at: string
  /** A lesson proposed by the agent waits for Keep or Remove. Only kept notes are used. */
  status: 'proposed' | 'kept'
  /** How many times the agent has suggested the same thing. */
  seen: number
}

/** A standing goal worked on across sessions. The agent checks "done when" with real computations before it calls a goal done. */
export interface Goal {
  id: string
  agentId: string
  outcome: string
  doneWhen: string[]
  constraints: string
  deadline?: string
  status: 'draft' | 'planned' | 'active' | 'blocked' | 'done'
  steps: { text: string; done: boolean }[]
  /** Results of the "done when" checks, from the last run. */
  checks: { text: string; pass: boolean; evidence: string }[]
  /** The question the agent is waiting on, when blocked. */
  question?: string
  log: { at: string; text: string }[]
  /** Runs used so far, and the limit. */
  runs: number
  maxRuns: number
  createdAt: string
}

export interface AgentProject {
  memory?: MemoryNote[]
  goals?: Goal[]
  id: string
  name: string
  /** The first agent. More agents are in `extraAgents`; use agentsOf(). */
  look: AgentLook
  autonomy: Autonomy
  extraAgents?: ProjectAgent[]
  /** The agent that gets the next message. */
  activeAgent?: string
  /** The agent working right now (stamps its messages). */
  workingAgent?: string
  /** Person in charge of team answers. */
  pic?: string
  /** Set while a team works: whether the working agent is contributing or writing the final answer. */
  workingTeam?: 'part' | 'final'
  files: ProjectFile[]
  /** Whole folders linked to the project, and the names of folders made inside it. */
  folders?: ProjectFolder[]
  groups?: string[]
  items: import('./types').ChatItem[]
  cells: import('./types').Cell[]
  proposals: Proposal[]
  /** The user has agreed the plan for the current task (Plan first). */
  planPending?: boolean
  createdAt: string
  updatedAt: string
  turns: number
}

export interface AgentProjectMeta {
  id: string
  name: string
  look: AgentLook
  updatedAt: string
  turns: number
}

/** Extra events for agent projects, on top of the analysis events. */
export type ProjectEvent =
  | import('./types').AgentEvent
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'proposal-update'; proposal: Proposal }
  | { type: 'plan-ready' }
  | { type: 'memory'; note: MemoryNote }
  | { type: 'goal'; goal: Goal }

export interface ProjectInfo {
  /** Per table: what it is and how its columns map to letters, so formulas can be written. */
  tables: {
    table: string
    file: string
    sheet?: string
    kind: 'xlsx' | 'csv' | 'other'
    rows: number
    letters: { col: string; name: string }[]
    headerOk: boolean
    risky: string[]
    missing?: boolean
  }[]
}

export const MAIN_AGENT = 'main'

/** Every agent of a project, the first one first. */
export const agentsOf = (p: Pick<AgentProject, 'look' | 'autonomy' | 'extraAgents'>): ProjectAgent[] => [
  { id: MAIN_AGENT, look: p.look, autonomy: p.autonomy },
  ...(p.extraAgents ?? [])
]

export const agentById = (p: Pick<AgentProject, 'look' | 'autonomy' | 'extraAgents'>, id?: string): ProjectAgent => {
  const all = agentsOf(p)
  return all.find((a) => a.id === id) ?? all[0]
}

/** Change one agent of a project. */
export function patchAgent<T extends Pick<AgentProject, 'look' | 'autonomy' | 'extraAgents'>>(p: T, id: string, fn: (a: ProjectAgent) => ProjectAgent): T {
  if (id === MAIN_AGENT) {
    const a = fn({ id, look: p.look, autonomy: p.autonomy })
    return { ...p, look: a.look, autonomy: a.autonomy }
  }
  return { ...p, extraAgents: (p.extraAgents ?? []).map((x) => (x.id === id ? fn(x) : x)) }
}
