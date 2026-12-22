import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Session, SessionMeta } from '../shared/types'
import type { ChatMsg } from './providers/clients'
import { dataDir } from './store'

/**
 * Saved analyses. Each session is a JSON file in the app's local data folder; it can hold
 * notebook outputs (tables, figures), so it never leaves this computer.
 */
function dir(): string {
  const d = join(dataDir(), 'sessions')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

const safeId = (id: string): string => {
  if (!/^[\w-]{4,64}$/.test(id)) throw new Error('Bad session id')
  return id
}
const file = (id: string): string => join(dir(), `${safeId(id)}.json`)
const llmFile = (id: string): string => join(dir(), `${safeId(id)}.llm.json`)

export function listSessions(): SessionMeta[] {
  const out: SessionMeta[] = []
  for (const f of readdirSync(dir())) {
    if (!f.endsWith('.json') || f.endsWith('.llm.json')) continue
    try {
      const s: Session = JSON.parse(readFileSync(join(dir(), f), 'utf-8'))
      out.push({ id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt, turns: s.turns, pinned: s.pinned, mode: s.mode })
    } catch {
      /* skip a damaged file */
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getSession(id: string): Session | null {
  try {
    return JSON.parse(readFileSync(file(id), 'utf-8'))
  } catch {
    return null
  }
}

export function saveSession(s: Session): void {
  writeFileSync(file(s.id), JSON.stringify(s), 'utf-8')
}

export function deleteSession(id: string): void {
  rmSync(file(id), { force: true })
  rmSync(llmFile(id), { force: true })
}

/** The conversation as the model sees it (already filtered), so a session can be continued later. */
export interface LlmHistory {
  /** The table the conversation was about. If it changes, the AI starts fresh on the new table. */
  dataset?: string
  messages: ChatMsg[]
}

export function loadLlmHistory(id: string): LlmHistory {
  try {
    const raw = JSON.parse(readFileSync(llmFile(id), 'utf-8'))
    if (Array.isArray(raw)) return { messages: raw } // saved before tables were tracked
    return { dataset: raw.dataset, messages: Array.isArray(raw.messages) ? raw.messages : [] }
  } catch {
    return { messages: [] }
  }
}

export function saveLlmHistory(id: string, messages: ChatMsg[], dataset?: string): void {
  writeFileSync(llmFile(id), JSON.stringify({ dataset, messages }), 'utf-8')
}

/** Rename or pin without touching updatedAt, so the list order stays stable. */
export function patchSession(id: string, patch: { title?: string; pinned?: boolean }): void {
  const s = getSession(id)
  if (!s) return
  if (patch.title !== undefined) s.title = patch.title.trim().slice(0, 120) || s.title
  if (patch.pinned !== undefined) s.pinned = patch.pinned
  saveSession(s)
}

/** Ids of sessions whose title or conversation text contains the query (case-insensitive). */
export function searchSessions(q: string): string[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  const hits: string[] = []
  for (const meta of listSessions()) {
    const s = getSession(meta.id)
    if (!s) continue
    const text = [s.title, ...s.items.map((i) => i.text ?? '')].join('\n').toLowerCase()
    if (text.includes(needle)) hits.push(s.id)
  }
  return hits
}
