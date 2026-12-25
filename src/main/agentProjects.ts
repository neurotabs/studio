import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { basename, dirname, extname, join } from 'path'
import type { AgentProject, AgentProjectMeta, ProjectFile, ProjectInfo, Proposal } from '../shared/agents'
import { audit } from './audit'
import { kernel } from './kernel'
import { dataDir } from './store'

/**
 * Agent projects: one JSON file per project in the app's local data folder, holding the conversation,
 * the agent's name and look, and the list of changes. Snapshots of files the agent changed are kept
 * next to it so a change can be undone. Nothing here leaves the computer.
 */
function dir(): string {
  const d = join(dataDir(), 'agents')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}
export const safeId = (id: string): string => {
  if (!/^[\w-]{4,64}$/.test(id)) throw new Error('Bad project id')
  return id
}
const file = (id: string): string => join(dir(), `${safeId(id)}.json`)
export const snapshotDir = (id: string): string => join(dir(), safeId(id), 'snapshots')

export function listProjects(): AgentProjectMeta[] {
  const out: AgentProjectMeta[] = []
  for (const f of readdirSync(dir())) {
    if (!f.endsWith('.json') || f.endsWith('.llm.json')) continue
    try {
      const p: AgentProject = JSON.parse(readFileSync(join(dir(), f), 'utf-8'))
      out.push({ id: p.id, name: p.name, look: p.look, updatedAt: p.updatedAt, turns: p.turns })
    } catch {
      /* skip a damaged file */
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getProject(id: string): AgentProject | null {
  try {
    return JSON.parse(readFileSync(file(id), 'utf-8'))
  } catch {
    return null
  }
}

export function saveProject(p: AgentProject): void {
  writeFileSync(file(p.id), JSON.stringify(p), 'utf-8')
}

export function deleteProject(id: string): void {
  rmSync(file(id), { force: true })
  const sdir = join(dataDir(), 'sessions')
  if (existsSync(sdir)) for (const f of readdirSync(sdir)) if (f.startsWith(`${safeId(id)}`) && f.endsWith('.llm.json')) rmSync(join(sdir, f), { force: true }) // the AI's side of the conversation is kept with the sessions' (see sessions.ts)
  rmSync(join(dir(), safeId(id)), { recursive: true, force: true })
}

const TABLE_EXTS = new Set(['.csv', '.tsv', '.txt', '.xlsx', '.xlsm', '.xls', '.parquet'])

/** Sheets of a file the user picked, so they can choose which ones the project uses. */
export async function sheetsOf(path: string): Promise<string[]> {
  if (!TABLE_EXTS.has(extname(path).toLowerCase())) throw new Error('That file type is not a table.')
  return kernel.agentSheets(path)
}

const tableName = (path: string, sheet: string | undefined, several: boolean): string => {
  const stem = basename(path, extname(path))
  const raw = several && sheet ? `${stem}_${sheet}` : stem
  return raw.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'table'
}

/** Read the chosen files (and sheets) into the kernel and describe them as project files. */
export async function attachFiles(picks: { path: string; sheets?: string[] }[]): Promise<ProjectFile[]> {
  const out: ProjectFile[] = []
  for (const pick of picks) {
    if (!TABLE_EXTS.has(extname(pick.path).toLowerCase())) throw new Error(`${basename(pick.path)} is not a table file.`)
    const sheets = pick.sheets?.length ? pick.sheets : [undefined]
    for (const sheet of sheets) {
      const prof = await kernel.load(pick.path, tableName(pick.path, sheet, sheets.length > 1), sheet)
      audit({ kind: 'dataset-load', detail: { file: pick.path, rows: prof.rows, cols: prof.cols, by: 'agent project' } })
      out.push({ path: pick.path, sheet: prof.sheet ?? sheet, table: prof.name })
    }
  }
  return out
}

/** Make the kernel ready for a project: load any table that is not open, tell the agent tools where the files are, and describe the sheets. */
export async function prepareProject(p: Pick<AgentProject, 'files'>): Promise<ProjectInfo> {
  const open = new Set((await kernel.datasets()).map((d) => d.name))
  for (const f of p.files) {
    if (open.has(f.table) || !existsSync(f.path)) continue
    try {
      await kernel.load(f.path, f.table, f.sheet)
    } catch {
      /* reported below as missing */
    }
  }
  const tables: Record<string, { path: string; sheet?: string | null }> = {}
  for (const f of p.files) tables[f.table] = { path: f.path, sheet: f.sheet }
  const first = p.files.find((f) => existsSync(f.path))
  await kernel.agentSetup(tables, first ? dirname(first.path) : null)
  const info = await kernel.agentInfo()
  const known = new Set(info.map((t) => t.table))
  for (const f of p.files) {
    if (!known.has(f.table)) info.push({ table: f.table, file: f.path, sheet: f.sheet, kind: 'other', rows: 0, letters: [], headerOk: false, risky: [], missing: true })
  }
  return { tables: info }
}

/** Put a file back as it was before a change. Only the newest change to a file can be undone safely. */
export async function undoProposal(projectId: string, p: Proposal): Promise<Proposal> {
  if (p.status !== 'applied') throw new Error('That change is not applied.')
  const made = p.kind === 'newfile' || (p.resultPath && p.resultPath !== p.file) ? p.resultPath ?? null : null // a new file or a copy
  if (made) {
    rmSync(made, { force: true })
  } else if (p.snapshot && existsSync(p.snapshot)) {
    copyFileSync(p.snapshot, p.file)
  } else {
    throw new Error('The snapshot is gone, so this change cannot be undone here.')
  }
  if (p.table && !made) await kernel.load(p.file, p.table, p.sheet).catch(() => {})
  audit({ kind: 'agent-write', detail: { project: projectId, change: p.id, action: 'undo', file: made ?? p.file } })
  return { ...p, status: 'undone' }
}
