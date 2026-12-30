import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { roleInfo, type AgentModel } from '../shared/agents'
import { effectiveLocality } from '../shared/catalog'
import { newPanel, typeInfo } from '../shared/dashPage'
import type { Dashboard, DashboardMeta, DashSuggestResult, DatasetProfile, Panel, PanelAgg, PanelSpec, PanelType } from '../shared/types'
import { audit } from './audit'
import { kernel } from './kernel'
import { schemaContext } from './privacy'
import { chat, ChatMsg } from './providers/clients'
import { dataDir, loadSettings } from './store'

/**
 * Saved dashboards. Each one is a JSON file in the app's local data folder. A panel holds
 * only aggregated numbers (or a figure or table the user pinned), never rows, so a
 * dashboard reopens even when its table is closed.
 */
function dir(): string {
  const d = join(dataDir(), 'dashboards')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}
const safeId = (id: string): string => {
  if (!/^[\w-]{4,64}$/.test(id)) throw new Error('Bad dashboard id')
  return id
}
const file = (id: string): string => join(dir(), `${safeId(id)}.json`)

export function listDashboards(): DashboardMeta[] {
  const out: DashboardMeta[] = []
  for (const f of readdirSync(dir())) {
    if (!f.endsWith('.json')) continue
    try {
      const d: Dashboard = JSON.parse(readFileSync(join(dir(), f), 'utf-8'))
      out.push({ id: d.id, title: d.title, panels: d.panels.length, palette: d.palette, theme: d.theme, updatedAt: d.updatedAt })
    } catch {
      /* skip a damaged file */
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getDashboard(id: string): Dashboard | null {
  try {
    return JSON.parse(readFileSync(file(id), 'utf-8'))
  } catch {
    return null
  }
}

export function saveDashboard(d: Dashboard): Dashboard {
  const saved = { ...d, updatedAt: new Date().toISOString() }
  writeFileSync(file(saved.id), JSON.stringify(saved), 'utf-8')
  return saved
}

export function deleteDashboard(id: string): void {
  rmSync(file(id), { force: true })
}

// ---------------------------------------------------------------- computing panels from open tables

export async function computePanel(type: PanelType, spec: PanelSpec): Promise<{ data: Panel['data']; title: string; subtitle: string }> {
  return kernel.dashPanel(type, spec)
}

/** Recompute every panel that came from a table, if that table is open. Panels that cannot be refreshed keep their numbers. */
export async function refreshDashboard(d: Dashboard): Promise<{ dashboard: Dashboard; refreshed: number; failed: string[] }> {
  const failed: string[] = []
  let refreshed = 0
  const panels: Panel[] = []
  for (const p of d.panels) {
    if (!p.spec || !typeInfo(p.type).computed) {
      panels.push(p)
      continue
    }
    try {
      const r = await computePanel(p.type, p.spec)
      panels.push({ ...p, data: r.data, updatedAt: new Date().toISOString() })
      refreshed++
    } catch (e: any) {
      failed.push(`${p.title || typeInfo(p.type).label}: ${e?.message ?? e}`)
      panels.push(p)
    }
  }
  return { dashboard: saveDashboard({ ...d, panels }), refreshed, failed }
}

// ---------------------------------------------------------------- "ask the AI to propose panels"

const TYPES: PanelType[] = ['number', 'bar', 'hbar', 'line', 'area', 'donut', 'hist', 'heat', 'table']
const AGGS: PanelAgg[] = ['count', 'mean', 'median', 'sum', 'pct']

const SUGGEST_PROMPT = `You design dashboard panels for one data table. Reply with ONLY a JSON array of 4 to 8 panels (no prose, no code fence). Each panel is an object:
{"type": "number|bar|hbar|line|area|donut|hist|heat|table", "title": "short title", "x": "column", "y": "column", "agg": "count|mean|median|sum|pct", "by": "column", "bins": 10, "eq": "value", "cols": ["column"]}
Rules:
- Use only the exact column names listed below. Never use identifier columns.
- number: agg count (rows), or agg mean/median/sum with y, or agg pct with y = a yes/no column (eq = the value that counts, if not 1).
- bar, hbar, donut: x = a category column (a numeric x is grouped into ranges); optional y with agg (default count); optional by = a second category (not for donut).
- line, area: x = a date or numeric column; y with agg. hist: x = a numeric column. heat: x and y.
- table: optional by (a category) and cols (columns to summarise).
- Start with two to four number panels, then charts. Leave out keys a type does not need.
- If the dashboard already has panels (listed below) do not repeat them. To remove some, reply with an object instead: {"panels": [ ...new panels, may be empty ], "remove": ["exact title of an existing panel"]}.
- You only build and explain dashboards. In that object form you may add "note": one or two plain sentences to the user. Use it to answer a question about the dashboard, to ask what you need to know, or, for work outside dashboards (prediction, cleaning files, literature), to say it is outside your job here and suggest opening an agent project, with "panels": []. Never state numbers you were not given.`

type DashAgent = { role: string; name: string; model?: AgentModel }

function pickProvider(own?: AgentModel): { provider: NonNullable<ReturnType<typeof loadSettings>['providers'][number]>; locality: 'local' | 'cloud' } {
  const s = loadSettings()
  const ownP = own && s.providers.find((p) => p.id === own.providerId)
  const useOwn = Boolean(ownP && (ownP.models ?? []).some((m) => m.id === own!.model))
  const base = useOwn ? ownP : s.providers.find((p) => p.id === s.activeProviderId)
  if (!base) throw new Error('No AI model selected yet. Add one in Providers.')
  const saved = useOwn ? { ...base, model: own!.model, effort: own!.effort } : base
  const locality = effectiveLocality(saved, saved.model)
  if (s.privacyMode === 'strict' && locality === 'cloud') {
    audit({ kind: 'blocked', provider: saved.name, locality: 'cloud', detail: 'Strict mode blocks cloud providers.' })
    throw new Error(`Strict privacy mode allows local models only, and "${saved.name}" runs in the cloud. Switch model or mode.`)
  }
  return { provider: { ...saved, locality }, locality }
}

function cleanSpec(raw: any, prof: DatasetProfile): { type: PanelType; spec: PanelSpec; title: string } | string {
  const type = String(raw?.type ?? '') as PanelType
  if (!TYPES.includes(type)) return `unknown chart type "${raw?.type}"`
  const names = new Set(prof.columns.map((c) => c.name))
  const col = (v: unknown): string | undefined => (typeof v === 'string' && names.has(v) ? v : undefined)
  for (const k of ['x', 'y', 'by'] as const) {
    if (raw[k] && !col(raw[k])) return `"${raw[k]}" is not a column`
  }
  const agg = AGGS.includes(raw.agg) ? (raw.agg as PanelAgg) : undefined
  const spec: PanelSpec = { table: prof.name, x: col(raw.x), y: col(raw.y), by: col(raw.by), agg }
  if (Number.isFinite(Number(raw.bins))) spec.bins = Math.max(3, Math.min(40, Math.round(Number(raw.bins))))
  if (raw.eq !== undefined && raw.eq !== null && raw.eq !== '') spec.eq = String(raw.eq)
  if (Array.isArray(raw.cols)) spec.cols = raw.cols.filter((c: unknown) => typeof c === 'string' && names.has(c)).slice(0, 8)
  const flagged = (n?: string): boolean => Boolean(n && prof.columns.find((c) => c.name === n)?.piiFlags.length)
  if (flagged(spec.x) || flagged(spec.y) || flagged(spec.by)) return 'it uses a column that may identify people'
  return { type, spec, title: typeof raw.title === 'string' ? raw.title.slice(0, 80) : '' }
}

export async function suggestPanels(table: string, request: string, agent?: DashAgent, existing: string[] = [], history: { from: 'user' | 'dash'; text: string }[] = []): Promise<DashSuggestResult> {
  const { provider, locality } = pickProvider(agent?.model)
  // The dashboard always delegates to Dash; only Dash's model is the user's choice.
  const who = roleInfo('analyst')
  const prof = (await kernel.datasets()).find((p) => p.name === table)
  if (!prof) throw new Error(`The table "${table}" is not open. Open it in Data first.`)
  const ctxTokens = locality === 'local' ? 4096 : 128000
  const budget = Math.floor((ctxTokens - Math.min(1024, Math.floor(ctxTokens / 4))) * 3)
  const schema = schemaContext([prof], locality, Math.min(30000, Math.max(800, budget - SUGGEST_PROMPT.length - 600)))
  const messages: ChatMsg[] = [
    { role: 'system', content: `You are an AI ${who.title} agent in NeuroTabs Studio. ${who.prompt}\n\n${SUGGEST_PROMPT}\n\nExisting panels on this dashboard: ${existing.length ? existing.slice(0, 30).map((t) => `"${t}"`).join(', ') : '(none)'}\n\nTable\n${schema}` },
    ...history.slice(-6).map((h): ChatMsg => ({ role: h.from === 'user' ? 'user' : 'assistant', content: String(h.text).slice(0, 400) })),
    { role: 'user', content: request.trim().slice(0, 600) || 'Propose a good overview dashboard of this table.' }
  ]
  audit({ kind: 'llm-request', provider: provider.name, locality, detail: { model: provider.model, purpose: 'dashboard panels', dataset: table, messages } })
  const reply = await chat(provider, messages)
  audit({ kind: 'llm-response', provider: provider.name, locality, detail: reply })
  let items: unknown[] = []
  let remove: string[] = []
  let note = ''
  try {
    const o = reply.indexOf('{')
    const a = reply.indexOf('[')
    if (o >= 0 && (a < 0 || o < a)) {
      const obj = JSON.parse(reply.slice(o, reply.lastIndexOf('}') + 1))
      items = Array.isArray(obj.panels) ? obj.panels : []
      note = typeof obj.note === 'string' ? obj.note.slice(0, 600) : ''
      remove = (Array.isArray(obj.remove) ? obj.remove : []).filter((t: unknown): t is string => typeof t === 'string' && existing.includes(t)).slice(0, 10)
    } else {
      items = JSON.parse(reply.slice(a, reply.lastIndexOf(']') + 1))
    }
  } catch {
    throw new Error('The AI did not return panels in the expected form. Try again, or build panels by hand.')
  }
  const panels: Panel[] = []
  const skipped: string[] = []
  for (const raw of items.slice(0, 10)) {
    const c = cleanSpec(raw, prof)
    if (typeof c === 'string') {
      skipped.push(`${(raw as any)?.title ?? 'A panel'}: ${c}`)
      continue
    }
    try {
      const r = await computePanel(c.type, c.spec)
      panels.push(newPanel(c.type, r.data, c.title || r.title, { subtitle: r.subtitle, spec: c.spec, color: panels.length % 3 }))
    } catch (e: any) {
      skipped.push(`${c.title || c.type}: ${e?.message ?? e}`)
    }
  }
  return {
    panels,
    remove,
    agent: { name: who.defaultName, role: who.role },
    note,
    skipped,
    sent: `Asked ${provider.name} (${locality}). Sent: your request, column names, types and summary statistics. Not sent: raw rows.`
  }
}
