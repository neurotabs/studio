import { execFile } from 'child_process'
import { existsSync, readdirSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { DetectedProvider } from '../../shared/types'

/**
 * Looks for LLM runtimes on this machine. Read-only: it only checks PATH, localhost
 * ports, folder names and env-variable *names*. Nothing is sent off the machine.
 */

function which(cmd: string): Promise<string | null> {
  const finder = process.platform === 'win32' ? 'where' : 'which'
  return new Promise((resolve) => {
    execFile(finder, [cmd], { windowsHide: true, timeout: 3000 }, (err, stdout) => {
      resolve(err ? null : stdout.toString().split(/\r?\n/)[0].trim() || null)
    })
  })
}

async function probeModels(port: number): Promise<string[] | null> {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 900)
    const res = await fetch(`http://127.0.0.1:${port}/v1/models`, { signal: ctrl.signal })
    clearTimeout(t)
    if (!res.ok) return null
    const body: any = await res.json()
    return (body?.data ?? []).map((m: any) => String(m.id))
  } catch {
    return null
  }
}

const TABULAR_HINTS = /tab(ular|pfn|icl|dpt)|limix|kumo|lattice|causilo|inpriora|mitra|carte/i

function hfModels(): { chat: string[]; tabular: string[] } {
  const hub = join(homedir(), '.cache', 'huggingface', 'hub')
  const out = { chat: [] as string[], tabular: [] as string[] }
  if (!existsSync(hub)) return out
  for (const d of readdirSync(hub)) {
    if (!d.startsWith('models--')) continue
    const id = d.slice(8).replace('--', '/')
    ;(TABULAR_HINTS.test(id) ? out.tabular : out.chat).push(id)
  }
  return out
}

const SERVERS = [
  { port: 11434, label: 'Ollama server', name: 'Ollama' },
  { port: 1234, label: 'LM Studio server', name: 'LM Studio' },
  { port: 8080, label: 'llama-server (llama.cpp)', name: 'llama-server' }
]

const COMMANDS = [
  { cmd: 'claude', label: 'Claude Code CLI', locality: 'cloud' as const },
  { cmd: 'ollama', label: 'Ollama CLI', locality: 'local' as const },
  { cmd: 'lms', label: 'LM Studio CLI', locality: 'local' as const },
  { cmd: 'llama-server', label: 'llama.cpp server binary', locality: 'local' as const },
  { cmd: 'codex', label: 'OpenAI Codex CLI', locality: 'cloud' as const },
  { cmd: 'gemini', label: 'Gemini CLI', locality: 'cloud' as const }
]

const ENV_KEYS = [
  { env: 'OPENAI_API_KEY', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { env: 'ANTHROPIC_API_KEY', name: 'Anthropic API', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5' },
  { env: 'OPENROUTER_API_KEY', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: '' },
  { env: 'GEMINI_API_KEY', name: 'Gemini API', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: '' },
  { env: 'GROQ_API_KEY', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: '' }
]

export async function detectProviders(): Promise<DetectedProvider[]> {
  const found: DetectedProvider[] = []

  const [cmdHits, serverHits] = await Promise.all([
    Promise.all(COMMANDS.map(async (c) => ({ ...c, path: await which(c.cmd) }))),
    Promise.all(SERVERS.map(async (s) => ({ ...s, models: await probeModels(s.port) })))
  ])

  for (const s of serverHits) {
    if (!s.models) continue
    found.push({
      kind: 'server',
      label: s.label,
      detail: `Running on http://127.0.0.1:${s.port} with ${s.models.length} model(s)`,
      locality: 'local',
      models: s.models,
      suggestion: {
        name: s.name,
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${s.port}/v1`,
        model: s.models[0],
        locality: 'local'
      }
    })
  }

  for (const c of cmdHits) {
    if (!c.path) continue
    const running = c.cmd === 'ollama' ? serverHits[0].models : c.cmd === 'lms' ? serverHits[1].models : null
    found.push({
      kind: 'command',
      label: c.label,
      detail:
        c.path +
        (c.cmd === 'claude'
          ? ' (cloud model behind a local CLI: prompts go to Anthropic)'
          : (c.cmd === 'ollama' || c.cmd === 'lms') && !running
            ? ' (installed, server not running)'
            : ''),
      locality: c.locality,
      suggestion:
        c.cmd === 'claude'
          ? { name: 'Claude Code', type: 'claude-code', command: c.path, model: '', locality: 'cloud' }
          : undefined
    })
  }

  const folders: [string, string][] = [
    [join(homedir(), '.ollama', 'models'), 'Ollama model folder'],
    [join(homedir(), '.lmstudio', 'models'), 'LM Studio model folder']
  ]
  for (const [dir, label] of folders) {
    if (existsSync(dir)) found.push({ kind: 'folder', label, detail: dir, locality: 'local' })
  }
  const hf = hfModels()
  if (hf.chat.length || hf.tabular.length) {
    found.push({
      kind: 'folder',
      label: 'Hugging Face cache',
      detail: `${hf.chat.length} other model(s), ${hf.tabular.length} tabular model(s) (tabular models are not for chat)`,
      locality: 'local',
      models: [...hf.tabular.map((m) => `[tabular] ${m}`), ...hf.chat]
    })
  }

  for (const k of ENV_KEYS) {
    if (!process.env[k.env]) continue
    found.push({
      kind: 'env',
      label: `${k.env} is set`,
      detail: `${k.name}: cloud provider. The key is read only after you add it.`,
      locality: 'cloud',
      suggestion: { name: k.name, type: 'openai-compatible', baseUrl: k.baseUrl, model: k.model, locality: 'cloud' }
    })
  }
  return found
}

export function envKeyFor(baseUrl?: string): string | undefined {
  const k = ENV_KEYS.find((e) => e.baseUrl === baseUrl)
  return k ? process.env[k.env] : undefined
}

export async function listModels(baseUrl: string, apiKey?: string): Promise<string[]> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
  })
  if (!res.ok) {
    let detail = ''
    try {
      const b: any = await res.json()
      detail = b?.error?.message ?? b?.message ?? ''
    } catch {
      /* not JSON */
    }
    if (!apiKey && [401, 403, 404].includes(res.status)) {
      throw new Error('No API key is saved for this provider. Paste the key, press Enter or click Save key, then try again.')
    }
    throw new Error(`${res.status} ${res.statusText}${detail ? `: ${detail}` : ''}`)
  }
  const body: any = await res.json()
  // Some services (Gemini) prefix ids with "models/"; chat requests accept the bare name.
  return (body?.data ?? []).map((m: any) => String(m.id).replace(/^models\//, ''))
}
