// Types shared by the main process, preload and renderer.

export type Locality = 'local' | 'cloud'
export type ProviderType = 'openai-compatible' | 'claude-code'

/** A configured LLM provider. API keys are never stored here (see keystore). */
export interface ProviderConfig {
  id: string
  name: string
  type: ProviderType
  /** openai-compatible: base URL ending in /v1. claude-code: the command (default "claude"). */
  baseUrl?: string
  command?: string
  model?: string
  /** Claude Code only: how hard the model thinks (low, medium, high, xhigh, max). */
  effort?: string
  locality: Locality
  /** Which catalog entry this provider was connected from (see shared/catalog.ts). */
  catalogId?: string
  /** Models known for this provider, and whether each shows in the model picker. */
  models?: ModelEntry[]
  hasKey?: boolean
  lastTest?: ProviderTestResult
}

/** What the provider reported for one reply. Only real numbers; nothing here is estimated. */
export interface ModelUsage {
  /** Tokens the conversation used (input side). */
  used: number
  /** The model's context size, when the provider reports it. */
  limit?: number
  /** The exact model that answered (for example "claude-sonnet-5-5"), when reported. */
  model?: string
  effort?: string
  /** Claude plan usage reported by Claude Code: how much of each window is used (0 to 1) and when it resets (unix seconds). */
  plan?: { fiveHour?: { used: number; resetsAt: number }; sevenDay?: { used: number; resetsAt: number } }
}

export interface ModelEntry {
  id: string
  enabled: boolean
}

/** Result of checking a provider (key, server or CLI) before it is saved. */
export interface ProbeResult {
  ok: boolean
  models: string[]
  kind?: 'not-running' | 'bad-key' | 'not-installed' | 'not-signed-in' | 'error'
  error?: string
}

export interface ProbeRequest {
  catalogId: string
  baseUrl?: string
  apiKey?: string
  /** Probe an already connected provider with its saved key. */
  providerId?: string
}

export interface ConnectRequest {
  catalogId: string
  name?: string
  baseUrl?: string
  apiKey?: string
  models: ModelEntry[]
}

export interface ProviderTestResult {
  ok: boolean
  at: string
  latencyMs?: number
  message: string
}

/** Something found on this machine by the detector. Nothing is sent anywhere until the user adds it. */
export interface DetectedProvider {
  kind: 'command' | 'server' | 'folder' | 'env'
  label: string
  detail: string
  locality: Locality
  /** If set, the user can add it as a provider in one click. */
  suggestion?: Omit<ProviderConfig, 'id'>
  models?: string[]
}

export type PrivacyMode = 'strict' | 'standard'
export type ThemePref = 'system' | 'light' | 'dark'

export interface Settings {
  pythonPath: string
  privacyMode: PrivacyMode
  activeProviderId?: string
  providers: ProviderConfig[]
  maxAgentSteps: number
  theme: ThemePref
  /** Appearance: ids from renderer/appearance.ts. Missing means the default. */
  font?: string
  codeFont?: string
  textSize?: string
  connectors?: ConnectorsConfig
}

// ---------- Kernel ----------

export type CellOutput =
  | { type: 'stream'; name: 'stdout' | 'stderr'; text: string }
  | { type: 'html'; data: string; summary: string; text?: string; /** aggregate-only output of an nt helper */ safe?: boolean }
  | { type: 'text'; data: string }
  | { type: 'image'; data: string } // base64 PNG
  | { type: 'error'; ename: string; evalue: string; traceback: string }

export interface ExecResult {
  ok: boolean
  outputs: CellOutput[]
  durationMs: number
}

export interface ColumnProfile {
  name: string
  dtype: string
  kind: 'numeric' | 'categorical' | 'datetime' | 'text' | 'boolean'
  missing: number
  missingPct: number
  unique: number
  stats?: { mean: number; std: number; min: number; q25: number; median: number; q75: number; max: number }
  /** Category counts, with counts under 5 shown as "<5" (small-cell suppression). */
  top?: { value: string; count: number | '<5' }[]
  piiFlags: string[]
}

export interface DatasetProfile {
  name: string
  path: string
  rows: number
  cols: number
  columns: ColumnProfile[]
  duplicateRows: number
  warnings: string[]
  /** Binary columns that look like outcomes, best guess first. */
  outcomes: string[]
  /** Low-cardinality columns suitable for grouping (sex, smoking status…). */
  groups: string[]
  /** When the table came from an opened folder: the folder, the file inside it, and the Excel sheet. */
  folder?: string | null
  file?: string | null
  sheet?: string | null
}

/** An opened folder: what was read, and what was left out and why. */
export interface FolderInfo {
  folder: string
  name: string
  skipped: { file: string; reason: string }[]
  /** Other file types in the folder that were ignored, with counts (for example .pdf: 3). */
  ignored: Record<string, number>
  /** A table-count or size limit stopped the folder from being read in full. */
  limitHit: boolean
}

export interface FolderLoadResult extends FolderInfo {
  tables: DatasetProfile[]
}

/** What a question is about: one table, or every table of an opened folder. */
export interface AgentScope {
  /** A table name, or "folder:<path>". */
  key: string
  label: string
  kind: 'table' | 'folder'
  /** Names of the tables in scope. */
  tables: string[]
}

// ---------- Notebook / agent ----------

export interface Cell {
  id: string
  source: string
  origin: 'ai' | 'user'
  status: 'idle' | 'running' | 'done' | 'error'
  outputs: CellOutput[]
  durationMs?: number
  /** 'text' cells hold notes (markdown) and are never run. Missing means code. */
  kind?: 'code' | 'text'
  /** The AI's code, kept the first time the user edits it, so it can be restored. */
  originalSource?: string
}

export interface ChatItem {
  id: string
  kind: 'user' | 'assistant' | 'step' | 'note' | 'error' | 'receipt' | 'proposal' | 'plan'
  text?: string
  streaming?: boolean
  cellId?: string
  receipt?: Receipt
  /** Agent projects: the change this item shows, or (plan) a plan waiting for approval. */
  proposalId?: string
  /** Agent projects: which agent wrote or was asked this. */
  agentId?: string
  /** Team answers: a contributor's note (folded away) or the PIC's final answer. */
  team?: 'part' | 'final'
}

/** What left the machine for one LLM call: shown as a receipt under the answer. */
export interface Receipt {
  provider: string
  locality: Locality
  chars: number
  /** Plain-language list of what the payload contained. */
  contained: string[]
  withheld: string[]
  messages: { role: string; content: string }[]
}

/** Events the orchestrator streams to the renderer during a run. */
export type AgentEvent =
  | { type: 'status'; text: string }
  | { type: 'text-start'; id: string }
  | { type: 'delta'; id: string; text: string }
  | { type: 'text-end'; id: string; text: string }
  | { type: 'cell'; cell: Cell }
  | { type: 'receipt'; receipt: Receipt }
  | { type: 'note'; text: string }
  | { type: 'usage'; usage: ModelUsage }
  | { type: 'done' }
  | { type: 'error'; message: string }

export interface AuditEntry {
  at: string
  kind: 'llm-request' | 'llm-response' | 'blocked' | 'kernel-exec' | 'dataset-load' | 'dataset-close' | 'export' | 'install' | 'agent-write' | 'dataset-search'
  provider?: string
  locality?: Locality
  detail: unknown
}

export const GENERATED_BANNER =
  'Model-generated. Not a prediction for any real patient. Not clinical evidence.'

// ---------- Sessions (analysis history) ----------

export interface SessionMeta {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  /** Number of questions asked. */
  turns: number
  pinned?: boolean
  /** 'ds' = Data Science mode is on for this analysis. */
  mode?: 'ds'
}

/** One saved analysis: the conversation, its notebook cells and the tables it used. Stored locally only. */
export interface Session extends SessionMeta {
  items: ChatItem[]
  cells: Cell[]
  tables: { name: string; path: string; sheet?: string }[]
  /** Folders this analysis used (re-read when it is reopened). */
  folders?: string[]
  /** The table this analysis was last about (the one selected when the last question was asked). */
  dataset?: string
}

/** Agent events are tagged with the session they belong to, so a run can finish in the background. */
export interface SessionEvent {
  sessionId: string
  event: AgentEvent
}

// ---------- First-run / startup device check ----------

export type CheckState = 'ok' | 'missing' | 'outdated' | 'warn' | 'info'

export interface CheckItem {
  id: string
  group: 'python' | 'packages' | 'ai' | 'system'
  label: string
  detail: string
  state: CheckState
  /** Must be fixed before the app can analyse data. */
  required: boolean
  /** pip package to install when this item is missing. */
  pip?: string
}

export interface SetupReport {
  at: string
  pythonPath: string
  pythonVersion: string | null
  inVenv: boolean
  items: CheckItem[]
  /** Required items that are missing and can be installed with one click. */
  installable: string[]
  /** Python itself is missing or too old: cannot be fixed with pip. */
  needsPython: boolean
  ready: boolean
}

// ---------- Model connectors (specialist models the analyst calls as tools) ----------

export type ConnectorId = 'tabpfn' | 'medgemma' | 'scgpt' | 'synapse' | 'mlds'

export interface ConnectorConfig {
  enabled: boolean
  /** The user confirmed they accepted the model's licence / terms of use. */
  acceptedTerms: boolean
  baseUrl?: string
  model?: string
  modelDir?: string
  repoDir?: string
}

export type ConnectorsConfig = Record<ConnectorId, ConnectorConfig>

export interface ConnectorCheck {
  label: string
  ok: boolean
  detail: string
}

export interface ConnectorInfo {
  id: ConnectorId
  name: string
  vendor: string
  tagline: string
  input: string
  output: string
  callAs: string
  licence: string
  licenceUrl: string
  homepage: string
  config: ConnectorConfig
  checks: ConnectorCheck[]
  /** pip packages this connector needs that are not installed. */
  missingPackages: string[]
  ready: boolean
}

// ---------- Dashboards ----------

export type PanelType = 'number' | 'bar' | 'hbar' | 'line' | 'area' | 'donut' | 'hist' | 'heat' | 'table' | 'text' | 'image' | 'html'
export type PanelAgg = 'count' | 'mean' | 'median' | 'sum' | 'pct'

/** How a panel is computed from a loaded table. Only aggregates ever come out of it. */
export interface PanelSpec {
  table: string
  x?: string
  y?: string
  agg?: PanelAgg
  /** Split into several series (bar, line, area) or rows (table). */
  by?: string
  bins?: number
  top?: number
  /** number panel with agg "pct": the value of y that counts (default: 1 / True / the last sorted value). */
  eq?: string
  /** table panel: columns to summarise. */
  cols?: string[]
}

export interface Series {
  name: string
  values: (number | null)[]
  /** Counts under 5 are never shown. */
  suppressed?: boolean[]
}

export type PanelData =
  | { kind: 'number'; value: number | null; label: string; format: 'int' | 'pct' | 'num'; n: number; ci?: [number, number]; suppressed?: boolean }
  | { kind: 'series'; labels: string[]; series: Series[]; /** histogram: bin edges */ edges?: number[]; xTitle?: string; yTitle?: string; format?: 'int' | 'pct' | 'num'; note?: string }
  | { kind: 'heat'; xLabels: string[]; yLabels: string[]; values: (number | null)[][]; xTitle?: string; yTitle?: string }
  | { kind: 'table'; columns: string[]; rows: (string | number | null)[][] }
  | { kind: 'text'; text: string }
  | { kind: 'image'; data: string }
  | { kind: 'html'; html: string }

export interface Panel {
  id: string
  type: PanelType
  title: string
  subtitle?: string
  /** Grid size: columns (1-12) and rows. */
  w: number
  h: number
  /** Start colour inside the dashboard's palette. */
  color?: number
  /** Present when the panel can be recomputed from an open table. */
  spec?: PanelSpec
  data: PanelData
  updatedAt: string
}

export interface Dashboard {
  id: string
  title: string
  description?: string
  theme: 'dark' | 'light'
  palette: string
  panels: Panel[]
  /** The conversation with Dash about this dashboard. */
  ask?: { id: string; from: 'user' | 'dash'; text: string }[]
  /** Add the "model-generated" banner to the page (for dashboards that show generated data). */
  generated?: boolean
  createdAt: string
  updatedAt: string
}

export interface DashboardMeta {
  id: string
  title: string
  panels: number
  palette: string
  theme: 'dark' | 'light'
  updatedAt: string
}

export type DashFormat = 'html' | 'pdf' | 'png'

export interface DashSuggestResult {
  panels: Panel[]
  /** Titles of existing panels the agent suggests removing. Nothing is removed until the user approves. */
  remove: string[]
  agent: { name: string; role: string }
  /** A short message from the agent: an answer, a question, or why it cannot help here. */
  note?: string
  /** One line about what was sent to the AI model, for the receipt. */
  sent: string
  skipped: string[]
}
