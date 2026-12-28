import { spawn } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createInterface } from 'readline'
import type { ModelUsage, ProviderConfig, ProviderTestResult } from '../../shared/types'
import { getKey } from '../store'
import { envKeyFor } from './detect'

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant'
  content: string
}

type OnDelta = (text: string) => void
export type OnUsage = (u: ModelUsage) => void

/** One interface for every provider; streams text through onDelta and resolves with the full reply. */
export async function chat(p: ProviderConfig, messages: ChatMsg[], signal?: AbortSignal, onDelta?: OnDelta, onUsage?: OnUsage): Promise<string> {
  if (p.type === 'claude-code') return claudeCodeChat(p, messages, signal, onDelta, onUsage)
  return openAiChat(p, messages, signal, onDelta, onUsage)
}

function keyFor(p: ProviderConfig): string | undefined {
  return getKey(p.id) ?? envKeyFor(p.baseUrl)
}

async function openAiChat(p: ProviderConfig, messages: ChatMsg[], signal?: AbortSignal, onDelta?: OnDelta, onUsage?: OnUsage): Promise<string> {
  if (!p.baseUrl) throw new Error('This provider has no base URL.')
  if (!p.model) throw new Error('Pick a model for this provider first.')
  const key = keyFor(p)
  if (!key && p.locality === 'cloud') {
    throw new Error('No API key is saved for this provider. Paste the key in the API key box, press Enter, and check that it says "saved".')
  }
  const send = (stream: boolean): Promise<Response> =>
    fetch(`${p.baseUrl!.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: p.model, messages, temperature: 0.2, stream, ...(stream ? { stream_options: { include_usage: true } } : {}) })
    })
  let res = await send(true)
  // Some servers do not stream: ask again for a single reply.
  if (!res.ok && res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403) {
    res = await send(false)
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw new Error(`${p.name}: ${res.status} ${res.statusText} ${text.slice(0, 300)}`)
  }
  if (!(res.headers.get('content-type') ?? '').includes('event-stream')) {
    const body: any = await res.json().catch(() => null)
    const text = String(body?.choices?.[0]?.message?.content ?? body?.choices?.[0]?.text ?? '')
    if (typeof body?.usage?.prompt_tokens === 'number') onUsage?.({ used: body.usage.prompt_tokens, model: p.model })
    if (text) onDelta?.(text)
    return text
  }
  // Server-sent events: "data: {json}" lines, ending with "data: [DONE]".
  let full = ''
  let buf = ''
  const decoder = new TextDecoder()
  const reader = res.body.getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const line of lines) {
      const t = line.trim()
      if (!t.startsWith('data:')) continue
      const data = t.slice(5).trim()
      if (data === '[DONE]') continue
      try {
        const j = JSON.parse(data)
        if (typeof j?.usage?.prompt_tokens === 'number') onUsage?.({ used: j.usage.prompt_tokens, model: p.model })
        const d = j?.choices?.[0]?.delta?.content
        if (d) {
          full += d
          onDelta?.(d)
        }
      } catch {
        /* partial line */
      }
    }
  }
  return full
}

/**
 * Claude Code in headless mode. Built-in tools are switched off and it runs in an empty
 * temp folder, so it can only answer with text: it cannot read the user's files.
 * The whole conversation is sent each turn (stateless, no saved session).
 */
function claudeCodeChat(p: ProviderConfig, messages: ChatMsg[], signal?: AbortSignal, onDelta?: OnDelta, onUsage?: OnUsage): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'neurotabs-cc-'))
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const sysFile = join(dir, 'system.txt')
  writeFileSync(sysFile, system, 'utf-8')
  const transcript = messages
    .filter((m) => m.role !== 'system')
    .map((m) => `<${m.role}>\n${m.content}\n</${m.role}>`)
    .join('\n\n')
  const prompt = `${transcript}\n\nReply as the assistant to the last user turn. Reply with the assistant text only.`

  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--tools', '',
    '--system-prompt-file', sysFile,
    '--no-session-persistence',
    '--strict-mcp-config'
  ]
  if (p.model) args.push('--model', p.model)
  if (p.effort && /^[a-z]+$/.test(p.effort)) args.push('--effort', p.effort)

  return new Promise((resolve, reject) => {
    const proc = spawn(p.command || 'claude', args, { cwd: dir, windowsHide: true, signal })
    let streamed = ''
    let result: string | null = null
    let isError = false
    let err = ''
    let plan: ModelUsage['plan']
    createInterface({ input: proc.stdout }).on('line', (line) => {
      let ev: any
      try {
        ev = JSON.parse(line)
      } catch {
        return
      }
      if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') {
        streamed += ev.event.delta.text
        onDelta?.(ev.event.delta.text)
      } else if (ev.type === 'rate_limit_event') {
        // Your Claude plan: the share of the 5-hour and 7-day windows used, as Claude Code reports it.
        const w = ev.rate_limit_info?.unifiedWindows
        const pick = (x: any): { used: number; resetsAt: number } | undefined => (typeof x?.utilization === 'number' ? { used: x.utilization, resetsAt: Number(x.resetsAt) || 0 } : undefined)
        if (w) plan = { fiveHour: pick(w.five_hour), sevenDay: pick(w.seven_day) }
      } else if (ev.type === 'result') {
        result = typeof ev.result === 'string' ? ev.result : streamed
        isError = Boolean(ev.is_error)
        // Real numbers from Claude Code: tokens in the conversation, the context size, and the exact model name.
        const u = ev.usage
        const mu = ev.modelUsage && typeof ev.modelUsage === 'object' ? Object.entries<any>(ev.modelUsage)[0] : undefined
        if (u && typeof u.input_tokens === 'number') {
          onUsage?.({
            used: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
            limit: typeof mu?.[1]?.contextWindow === 'number' ? mu[1].contextWindow : undefined,
            model: mu?.[0],
            effort: p.effort,
            plan
          })
        }
      }
    })
    proc.stderr.on('data', (d) => (err += d.toString()))
    proc.on('error', (e) => {
      cleanup()
      reject(new Error(e.name === 'AbortError' ? 'Stopped.' : `Could not run Claude Code: ${e.message}`))
    })
    proc.on('close', (code) => {
      cleanup()
      if (result === null) return reject(new Error(`Claude Code exited with ${code}: ${err.slice(0, 400)}`))
      if (isError) return reject(new Error(`Claude Code: ${result}`))
      resolve(result || streamed)
    })
    proc.stdin.end(prompt, 'utf-8')
    function cleanup(): void {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    }
  })
}

/** Quick check: can the model follow the reply format the orchestrator relies on? */
export async function testProvider(p: ProviderConfig): Promise<ProviderTestResult> {
  const t0 = Date.now()
  const at = new Date().toISOString()
  try {
    const reply = await chat(p, [
      { role: 'system', content: 'You write short Python snippets. Answer with exactly one ```python fenced block and nothing else.' },
      { role: 'user', content: 'Write Python that prints the JSON object {"ok": true, "sum": 5} where sum is computed as 2+3, using the json module.' }
    ])
    const latencyMs = Date.now() - t0
    const code = /```(?:python|py)?\s*\n([\s\S]*?)```/i.exec(reply)?.[1]
    if (!code) return { ok: false, at, latencyMs, message: `Replied, but without a python code block: "${reply.slice(0, 120)}"` }
    const looksRight = /json/.test(code) && /print/.test(code)
    return {
      ok: looksRight,
      at,
      latencyMs,
      message: looksRight
        ? `Format test passed in ${(latencyMs / 1000).toFixed(1)} s`
        : 'Replied with code, but it does not look like the requested snippet'
    }
  } catch (e: any) {
    return { ok: false, at, latencyMs: Date.now() - t0, message: e?.message ?? String(e) }
  }
}
