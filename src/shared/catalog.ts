import type { Locality, ModelEntry, ProviderConfig, ProviderType } from './types'

/**
 * Providers the user can connect (shown on the Providers page, like OpenCode), plus the rules
 * that decide which models are on by default and whether a model really runs on this computer.
 */

export type CatalogAuth = 'api-key' | 'none' | 'claude-code' | 'custom'

export interface CatalogEntry {
  id: string
  name: string
  description: string
  type: ProviderType
  auth: CatalogAuth
  locality: Locality
  baseUrl?: string
  /** Extra badge on the row, for example "Free tier". */
  badge?: string
  /** Where to create an API key. */
  keyUrl?: string
  /** Instructions shown when a local runtime or the Claude Code CLI is not found. */
  setup?: { text: string; command?: string; installUrl: string; installLabel: string }
  /** Models switched on by default after connecting. If empty: all models for local runtimes, none for cloud. */
  suggested?: string[]
  /** For providers without a models endpoint. */
  fixedModels?: string[]
}

export const CLAUDE_MODELS = ['sonnet', 'opus', 'haiku', 'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']

const CLAUDE_LABELS: Record<string, string> = {
  sonnet: 'Sonnet (latest)',
  opus: 'Opus (latest)',
  haiku: 'Haiku (latest)',
  'claude-fable-5-2': 'Fable 5.2',
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-haiku-5-5': 'Haiku 5.5'
}

export const CATALOG: CatalogEntry[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    description: 'Claude models through your Claude plan',
    type: 'claude-code',
    auth: 'claude-code',
    locality: 'cloud',
    fixedModels: CLAUDE_MODELS,
    suggested: ['sonnet', 'opus', 'haiku'],
    setup: {
      text: 'Use your Claude plan or another Claude Code login. Install Claude Code and sign in first.',
      command: 'claude auth login',
      installUrl: 'https://claude.com/claude-code',
      installLabel: 'Install Claude Code'
    }
  },
  {
    id: 'ollama',
    name: 'Ollama',
    description: 'Open models running on this computer',
    type: 'openai-compatible',
    auth: 'none',
    locality: 'local',
    baseUrl: 'http://127.0.0.1:11434/v1',
    setup: {
      text: 'Ollama runs open models on this computer. Install it, start it, and download a model.',
      command: 'ollama pull llama3.2:3b',
      installUrl: 'https://ollama.com/download',
      installLabel: 'Install Ollama'
    }
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    description: 'Open models running on this computer, with an app to manage them',
    type: 'openai-compatible',
    auth: 'none',
    locality: 'local',
    baseUrl: 'http://127.0.0.1:1234/v1',
    setup: {
      text: 'In LM Studio, download a model and start the local server (Developer tab).',
      installUrl: 'https://lmstudio.ai/',
      installLabel: 'Install LM Studio'
    }
  },
  {
    id: 'llama-server',
    name: 'llama.cpp server',
    description: 'Run GGUF models with llama-server',
    type: 'openai-compatible',
    auth: 'none',
    locality: 'local',
    baseUrl: 'http://127.0.0.1:8080/v1',
    setup: {
      text: 'Start llama-server with a model file.',
      command: 'llama-server -m model.gguf --port 8080',
      installUrl: 'https://github.com/ggml-org/llama.cpp',
      installLabel: 'Get llama.cpp'
    }
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Gemini models, with a free tier',
    type: 'openai-compatible',
    auth: 'api-key',
    locality: 'cloud',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    badge: 'Free tier',
    keyUrl: 'https://aistudio.google.com/',
    suggested: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.6-flash']
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    description: 'Low-cost models for coding and reasoning',
    type: 'openai-compatible',
    auth: 'api-key',
    locality: 'cloud',
    baseUrl: 'https://api.deepseek.com',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    suggested: ['deepseek-flash', 'deepseek-v4-pro']
  },
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'GPT models from OpenAI',
    type: 'openai-compatible',
    auth: 'api-key',
    locality: 'cloud',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys'
  },
  {
    id: 'groq',
    name: 'Groq',
    description: 'Very fast open models, with a free tier',
    type: 'openai-compatible',
    auth: 'api-key',
    locality: 'cloud',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    description: 'One key for many hosted models',
    type: 'openai-compatible',
    auth: 'api-key',
    locality: 'cloud',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys'
  },
  {
    id: 'custom',
    name: 'Custom endpoint',
    description: 'Any OpenAI-compatible server',
    type: 'openai-compatible',
    auth: 'custom',
    locality: 'cloud'
  }
]

export const catalogEntry = (id?: string): CatalogEntry | undefined => CATALOG.find((c) => c.id === id)

const trimUrl = (u?: string): string => (u ?? '').replace(/\/+$/, '').toLowerCase()

/** Which catalog entry a saved provider belongs to (for providers saved before the catalog existed). */
export function catalogFor(p: Pick<ProviderConfig, 'catalogId' | 'type' | 'baseUrl'>): CatalogEntry {
  const byId = catalogEntry(p.catalogId)
  if (byId) return byId
  if (p.type === 'claude-code') return catalogEntry('claude-code')!
  const byUrl = CATALOG.find((c) => c.baseUrl && trimUrl(c.baseUrl) === trimUrl(p.baseUrl))
  return byUrl ?? catalogEntry('custom')!
}

export function isLoopbackUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return h === 'localhost' || h === '::1' || /^127\./.test(h)
  } catch {
    return false
  }
}

/** Models served from the provider's own cloud, even through a local runtime (Ollama "…:cloud"). */
export const CLOUD_MODEL_RE = /[:\-]cloud$/i

/**
 * Where a request really goes. A provider marked cloud is always cloud; a local runtime is local,
 * except for its cloud-hosted models, which send data off this computer.
 */
export function effectiveLocality(p: Pick<ProviderConfig, 'locality'>, model?: string): Locality {
  if (p.locality === 'cloud') return 'cloud'
  return model && CLOUD_MODEL_RE.test(model) ? 'cloud' : 'local'
}

export function defaultEnabled(entry: CatalogEntry | undefined, locality: Locality, id: string): boolean {
  if (locality === 'local' && CLOUD_MODEL_RE.test(id)) return false
  if (entry?.suggested?.length) return entry.suggested.includes(id)
  return locality === 'local'
}

export function sortModelIds(ids: string[], entry?: CatalogEntry): string[] {
  const first = entry?.suggested ?? []
  const rank = (id: string): number => {
    const i = first.indexOf(id)
    return i >= 0 ? i : first.length
  }
  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

/** Keep the user's on/off choices, add new models with their default, and drop models the provider no longer lists. */
export function mergeModels(
  existing: ModelEntry[] | undefined,
  fetched: string[],
  entry: CatalogEntry | undefined,
  locality: Locality,
  keep?: string
): ModelEntry[] {
  const prev = new Map((existing ?? []).map((m) => [m.id, m.enabled]))
  const ids = sortModelIds(keep && !fetched.includes(keep) ? [...fetched, keep] : fetched, entry)
  return ids.map((id) => ({ id, enabled: prev.has(id) ? Boolean(prev.get(id)) : id === keep ? true : defaultEnabled(entry, locality, id) }))
}

export function modelLabel(id: string): string {
  if (CLAUDE_LABELS[id]) return CLAUDE_LABELS[id]
  return prettyClaude(id) ?? id
}

/** "claude-sonnet-5-6" -> "Sonnet 5.6". Undefined when it is not a Claude id. */
export function prettyClaude(id: string): string | undefined {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?(?:\[.*\])?$/i.exec(id)
  if (!m) return undefined
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}`
}

export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

/** The model a provider is using, or the first one switched on. */
export function pickModel(p: Pick<ProviderConfig, 'model' | 'models'>): string | undefined {
  const on = (p.models ?? []).filter((m) => m.enabled)
  if (p.model && on.some((m) => m.id === p.model)) return p.model
  return on[0]?.id ?? p.model
}
