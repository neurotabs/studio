import { execFile } from 'child_process'
import { randomUUID } from 'crypto'
import {
  catalogEntry,
  catalogFor,
  effectiveLocality,
  isLoopbackUrl,
  mergeModels,
  pickModel,
  sortModelIds
} from '../../shared/catalog'
import type { ConnectRequest, ModelEntry, ProbeRequest, ProbeResult, Settings } from '../../shared/types'
import { getKey, loadSettings, saveSettings, setKey } from '../store'

/**
 * Connecting providers and choosing models (the Providers and Models pages). A provider is
 * checked first (probe) and only saved once the user confirms which models to show.
 */

function run(cmd: string, args: string[], timeout = 15000): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout }, (err, stdout) => resolve({ ok: !err, out: String(stdout) }))
  })
}

async function which(cmd: string): Promise<string | null> {
  const r = await run(process.platform === 'win32' ? 'where' : 'which', [cmd], 5000)
  return r.ok ? (r.out.split(/\r?\n/)[0].trim() || null) : null
}

type Fetched = { ok: true; ids: string[] } | { ok: false; status?: number; message: string; refused?: boolean }

async function fetchModelIds(baseUrl: string, key?: string): Promise<Fetched> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      signal: ctrl.signal,
      headers: key ? { Authorization: `Bearer ${key}` } : {}
    })
    if (!res.ok) {
      let detail = ''
      try {
        const b: any = await res.json()
        detail = b?.error?.message ?? b?.message ?? ''
      } catch {
        /* not JSON */
      }
      return { ok: false, status: res.status, message: detail || res.statusText }
    }
    const body: any = await res.json()
    const list: any[] = body?.data ?? body?.models ?? []
    // Some services (Gemini) prefix ids with "models/"; chat requests accept the bare name.
    const ids = list.map((m) => String(m?.id ?? m?.name ?? '').replace(/^models\//, '')).filter(Boolean)
    return { ok: true, ids }
  } catch (e: any) {
    if (e?.name === 'AbortError') return { ok: false, message: 'The server did not answer in time.' }
    const code = e?.cause?.code ?? ''
    return { ok: false, refused: code === 'ECONNREFUSED' || code === 'ECONNRESET', message: code || e?.message || String(e) }
  } finally {
    clearTimeout(timer)
  }
}

async function probeClaude(): Promise<ProbeResult> {
  const path = await which('claude')
  if (!path) return { ok: false, models: [], kind: 'not-installed', error: 'Claude Code was not found on this computer.' }
  const st = await run(path, ['auth', 'status'])
  try {
    if (JSON.parse(st.out).loggedIn === false) {
      return { ok: false, models: [], kind: 'not-signed-in', error: 'Claude Code is installed, but you are not signed in.' }
    }
  } catch {
    /* no JSON: assume signed in; Test will tell */
  }
  return { ok: true, models: sortModelIds(catalogEntry('claude-code')!.fixedModels ?? [], catalogEntry('claude-code')) }
}

/** Check a key, server or CLI. Nothing is saved. */
export async function probe(req: ProbeRequest): Promise<ProbeResult> {
  const entry = catalogEntry(req.catalogId)
  if (!entry) return { ok: false, models: [], kind: 'error', error: 'Unknown provider.' }
  if (entry.auth === 'claude-code') return probeClaude()

  const saved = req.providerId ? loadSettings().providers.find((p) => p.id === req.providerId) : undefined
  const baseUrl = (req.baseUrl ?? saved?.baseUrl ?? entry.baseUrl ?? '').trim()
  if (!baseUrl) return { ok: false, models: [], kind: 'error', error: 'Enter the server address.' }
  if (!/^https?:\/\//i.test(baseUrl)) return { ok: false, models: [], kind: 'error', error: 'The address must start with http:// or https://.' }
  const key = req.apiKey?.trim() || (saved ? getKey(saved.id) : undefined)
  const local = isLoopbackUrl(baseUrl)
  if (key && !local && !/^https:/i.test(baseUrl)) {
    return { ok: false, models: [], kind: 'error', error: 'API keys are only sent over https. Use an https:// address.' }
  }
  if (entry.auth === 'api-key' && !key) return { ok: false, models: [], kind: 'bad-key', error: 'Enter your API key.' }

  const r = await fetchModelIds(baseUrl, key)
  if (r.ok) {
    if (!r.ids.length) {
      return { ok: false, models: [], kind: 'error', error: `${entry.name} answered, but it has no models yet. Download or load one first.` }
    }
    return { ok: true, models: sortModelIds(r.ids, entry) }
  }
  if ([400, 401, 403].includes(r.status ?? 0) || (r.status === 404 && entry.auth === 'api-key')) {
    return { ok: false, models: [], kind: 'bad-key', error: `${entry.name} did not accept this API key.${r.message ? ' ' + r.message : ''}`.trim() }
  }
  if (r.refused || (local && r.status === undefined)) {
    return { ok: false, models: [], kind: 'not-running', error: `${entry.name} is not running at ${baseUrl}.` }
  }
  return { ok: false, models: [], kind: 'error', error: `${r.status ? `${r.status} ` : ''}${r.message}`.trim() }
}

const dedupe = (models: ModelEntry[]): ModelEntry[] => {
  const seen = new Map<string, ModelEntry>()
  for (const m of models) if (m.id && !seen.has(m.id)) seen.set(m.id, { id: m.id, enabled: Boolean(m.enabled) })
  return [...seen.values()]
}

/** Save a checked provider with the models the user chose. */
export async function connect(req: ConnectRequest): Promise<Settings> {
  const entry = catalogEntry(req.catalogId)
  if (!entry) throw new Error('Unknown provider.')
  const models = dedupe(req.models)
  if (!models.some((m) => m.enabled)) throw new Error('Switch on at least one model.')

  const s = loadSettings()
  const baseUrl = entry.auth === 'claude-code' ? undefined : (req.baseUrl ?? entry.baseUrl)?.trim().replace(/\/+$/, '')
  const norm = (u?: string): string => (u ?? '').replace(/\/+$/, '').toLowerCase()
  let p =
    entry.id === 'custom'
      ? s.providers.find((x) => norm(x.baseUrl) === norm(baseUrl))
      : s.providers.find((x) => catalogFor(x).id === entry.id)
  // Where it runs follows the address: only this computer counts as local.
  const locality = entry.auth === 'claude-code' ? 'cloud' : isLoopbackUrl(baseUrl ?? '') ? 'local' : 'cloud'
  if (!p) {
    p = { id: randomUUID(), name: (entry.id === 'custom' && req.name?.trim()) || entry.name, type: entry.type, catalogId: entry.id, locality, baseUrl }
    s.providers.push(p)
  } else {
    p.catalogId = entry.id
    p.locality = locality
    if (baseUrl) p.baseUrl = baseUrl
    if (entry.id === 'custom' && req.name?.trim()) p.name = req.name.trim()
  }
  if (entry.auth === 'claude-code' && !p.command) p.command = (await which('claude')) ?? 'claude'
  p.models = models
  p.model = pickModel(p)
  if (req.apiKey?.trim()) setKey(p.id, req.apiKey.trim())
  if (!s.activeProviderId || !s.providers.some((x) => x.id === s.activeProviderId)) s.activeProviderId = p.id
  return saveSettings(s)
}

/** Use this model for analyses. */
export function selectModel(providerId: string, model: string): Settings {
  const s = loadSettings()
  const p = s.providers.find((x) => x.id === providerId)
  if (!p) throw new Error('Provider not found.')
  if (s.privacyMode === 'strict' && effectiveLocality(p, model) === 'cloud') {
    throw new Error('Strict privacy mode allows models that run on this computer only.')
  }
  const models = p.models ?? []
  const known = models.find((m) => m.id === model)
  if (known) known.enabled = true
  else models.push({ id: model, enabled: true })
  p.models = models
  p.model = model
  s.activeProviderId = p.id
  return saveSettings(s)
}

/** A model the provider reported while answering that the list did not have yet: add it (switched off) so new versions appear without an app update. */
export function learnModel(providerId: string, model: string): void {
  const s = loadSettings()
  const p = s.providers.find((x) => x.id === providerId)
  if (!p || !model || (p.models ?? []).some((m) => m.id === model)) return
  p.models = [...(p.models ?? []), { id: model, enabled: false }]
  saveSettings(s)
}

/** Refresh every provider's model list (new models appear without an app update). Quiet: errors are ignored. */
export async function autoDetectModels(): Promise<{ found: number; failed: string[]; skipped: string[] }> {
  const s = loadSettings()
  let found = 0
  const failed: string[] = []
  const skipped: string[] = []
  for (const p of s.providers) {
    if (s.privacyMode === 'strict' && p.locality === 'cloud') {
      skipped.push(p.name)
      continue
    }
    const before = new Set((p.models ?? []).map((m) => m.id))
    try {
      const next = await refreshModels(p.id)
      found += (next.providers.find((x) => x.id === p.id)?.models ?? []).filter((m) => !before.has(m.id)).length
    } catch {
      failed.push(p.name)
    }
  }
  return { found, failed, skipped }
}

/** Show or hide one model in the model picker. The model in use cannot be hidden. */
export function setModelEnabled(providerId: string, model: string, enabled: boolean): Settings {
  const s = loadSettings()
  const p = s.providers.find((x) => x.id === providerId)
  if (!p) throw new Error('Provider not found.')
  if (!enabled && s.activeProviderId === p.id && p.model === model) throw new Error('This model is in use. Pick another model first.')
  const m = (p.models ?? []).find((x) => x.id === model)
  if (m) m.enabled = enabled
  else p.models = [...(p.models ?? []), { id: model, enabled }]
  p.model = pickModel(p)
  return saveSettings(s)
}

export function setAllModels(providerId: string, enabled: boolean): Settings {
  const s = loadSettings()
  const p = s.providers.find((x) => x.id === providerId)
  if (!p) throw new Error('Provider not found.')
  const inUse = s.activeProviderId === p.id ? p.model : undefined
  p.models = (p.models ?? []).map((m) => ({ ...m, enabled: enabled || m.id === inUse }))
  p.model = pickModel(p)
  return saveSettings(s)
}

/** Ask the provider for its current model list, keeping the user's on/off choices. */
export async function refreshModels(providerId: string): Promise<Settings> {
  const first = loadSettings().providers.find((x) => x.id === providerId)
  if (!first) throw new Error('Provider not found.')
  const entry = catalogFor(first)
  let ids: string[]
  if (entry.fixedModels) ids = entry.fixedModels
  else {
    const r = await probe({ catalogId: entry.id, providerId, baseUrl: first.baseUrl })
    if (!r.ok) throw new Error(r.error ?? 'Could not reach the provider.')
    ids = r.models
  }
  const s = loadSettings()
  const p = s.providers.find((x) => x.id === providerId)
  if (!p) throw new Error('Provider not found.')
  p.models = mergeModels(p.models, ids, entry, p.locality, p.model)
  p.model = pickModel(p)
  return saveSettings(s)
}

/** Replace the API key after checking that the provider accepts it. */
export async function updateKey(providerId: string, apiKey: string): Promise<Settings> {
  const p = loadSettings().providers.find((x) => x.id === providerId)
  if (!p) throw new Error('Provider not found.')
  const r = await probe({ catalogId: catalogFor(p).id, providerId, baseUrl: p.baseUrl, apiKey })
  if (!r.ok) throw new Error(r.error ?? 'The provider did not accept this key.')
  setKey(providerId, apiKey.trim())
  return refreshModels(providerId)
}
