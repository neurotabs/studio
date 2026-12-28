import { randomUUID } from 'crypto'
import { basename } from 'path'
import { effectiveLocality } from '../shared/catalog'
import { applyGoalReply, extractMemory, goalPrompt, memoryPrompt } from './agentMemory'
import { roleInfo, TONE_PROMPT, type Goal, type MemoryNote, type AgentProject, type ProjectEvent, type ProjectInfo, type Proposal } from '../shared/agents'
import type { Cell, ProviderConfig } from '../shared/types'
import { audit } from './audit'
import { learnModel } from './providers/manage'
import { kernel } from './kernel'
import { CODE_RE, fitHistory, makeReceipt } from './orchestrator'
import { prepareProject, snapshotDir } from './agentProjects'
import { resultForLLM, schemaContext } from './privacy'
import { chat, ChatMsg } from './providers/clients'
import { loadLlmHistory, saveLlmHistory } from './sessions'
import { loadSettings } from './store'

/**
 * Runs a project agent. The loop is the analysis loop (the AI writes one Python block, this computer runs it,
 * a filtered summary comes back), with one difference: files are never written by the AI's code. The `ag` helpers
 * only stage a change. Each staged change is shown to the user, who approves or rejects it; an approved change to
 * a file the user attached is applied after a snapshot, so it can be undone.
 */

type Hooks = { emit: (e: ProjectEvent) => void }
type Project = Pick<AgentProject, 'id' | 'look' | 'autonomy' | 'files' | 'folders'> & { agentId?: string; memory?: MemoryNote[] }
export type GoalRun = { goal: Goal; phase: 'plan' | 'step' }

const controllers = new Map<string, AbortController>()
const waiting = new Map<string, { project: string; resolve: (approve: boolean) => void }>()

export function cancelProject(id: string): void {
  controllers.get(id)?.abort()
  for (const [pid, w] of waiting) {
    if (w.project === id) {
      waiting.delete(pid)
      w.resolve(false)
    }
  }
}

export function decideProposal(proposalId: string, approve: boolean): void {
  const w = waiting.get(proposalId)
  if (!w) return
  waiting.delete(proposalId)
  w.resolve(approve)
}

/** Code that would write or delete files, or reach out, by itself. Agents change files only through `ag`. */
const FORBIDDEN: [RegExp, string][] = [
  [/\.to_(excel|csv|parquet|json|pickle|feather|hdf|sql|html|markdown|latex|xml|stata|orc)\s*\(/, 'writing a file with .to_*()'],
  [/\bopen\s*\([^)]*['"][^'"]*[wax+][^'"]*['"]/, 'opening a file for writing'],
  [/\bopenpyxl\b|\bxlsxwriter\b|\bxlwt\b/i, 'using an Excel library directly'],
  [/\bshutil\b|\bos\.(remove|rename|replace|unlink|rmdir|makedirs|mkdir|system|startfile)\b|\.unlink\s*\(|\.write_(text|bytes)\s*\(|\bsubprocess\b/, 'changing files or running programs'],
  [/\b(requests|urllib|socket|http\.client|httpx|ftplib|smtplib)\b/, 'using the network'],
  [/\bsavefig\s*\(/, 'saving a figure to a file (figures are shown automatically)']
]

export function blockedCode(code: string): string | null {
  for (const [re, what] of FORBIDDEN) if (re.test(code)) return what
  return null
}

const FIXED_RULES = `Fixed rules (the user cannot switch these off)
- You are an AI agent, not a person and not a clinician. You give no diagnosis, treatment or dosing advice. Results are for research and everyday work, not clinical decisions.
- You do not see raw data. The app runs your Python in a local kernel and sends back a short summary. Never print individual rows, identifiers or free text; report counts from 1 to 4 as "<5".
- You never write, save, delete or rename files yourself. Changes to files happen only through the \`ag\` helpers below, which STAGE a change. The user sees a preview and approves or rejects it. Never use .to_excel, .to_csv, open(..., 'w'), openpyxl, shutil or os to write: the app refuses to run such code.
- Writing to a file the user attached always needs their approval. Never try to get around it.
- If it is unclear which table, sheet, column or file the user means, or a needed column is missing, ask ONE short question and write no code. Do not guess.
- Numbers must come from the data: compute them with pandas, never from memory. Say what you did in a sentence the user can check.
- Never invent rows, references or results.`

const AG_DOC = `Your helpers for working with the project files (variable \`ag\`; the tables are DataFrames named as listed below; pd and np are loaded)
- ag.files(): the project's tables. ag.letters(table): column letters and names.
- ag.add_column(table, header, formula='=B{r}*C{r}', expected=<pandas Series of the values the formula should give>): stage a new column at the end. {r} is the row number. For values instead of formulas pass values=<list or Series>. ALWAYS pass expected= for formulas: the app recomputes the formula and refuses it if it disagrees with pandas.
- ag.set_cell(table, 'F102', '=SUM(F2:F101)', expected=<number>), ag.set_cells(table, {'F2': 3, 'F3': '=F2+1'}): stage single cells. A string starting with = is a formula.
- ag.update_column(table, header, values=<Series>): stage cleaned values for an existing column (only changed cells are written).
- ag.save_table(df, 'name.xlsx'): stage a NEW file (a summary, a filtered or cleaned copy). Use this when the user asks for "a summary", "a new sheet" or "a copy"; use the add/set/update helpers when the user asks to add to or change their file.
Excel formulas: the sheet's header is row 1 and data starts in row 2, so DataFrame row i is Excel row i+2. Use the column letters listed below. Formulas calculate when the file is opened in Excel, so a formula column read back with pandas looks empty. Do not compute with it afterwards.
After you stage something, STOP and say in one sentence what you staged; wait for the user's decision, which comes back in the next message. Stage at most one logical change per reply.
Other tools: nt.table1, nt.missing_report, nt.plausibility, nt.predict, nt.ds_* as in a normal analysis. End a block with a DataFrame to show it as a table.`

function infoText(info: ProjectInfo): string {
  if (!info.tables.length) return 'The project has no files yet. Ask the user to attach a table.'
  return info.tables
    .map((t) => {
      if (t.missing) return `- ${t.table}: the file ${basename(t.file)} was not found, so the table is not available. Tell the user.`
      const head = `- \`${t.table}\` from ${basename(t.file)}${t.sheet ? ` [sheet ${t.sheet}]` : ''}: ${t.rows.toLocaleString()} data rows, ${t.kind === 'xlsx' ? 'Excel' : t.kind === 'csv' ? 'CSV (values only, no formulas)' : 'other format (changes are saved as an Excel copy)'}`
      const letters = t.letters.length ? `\n  Columns: ${t.letters.slice(0, 60).map((l) => `${l.col}=${l.name}`).join(', ')}${t.letters.length > 60 ? ', …' : ''}` : ''
      const warn: string[] = []
      if (t.kind === 'xlsx' && !t.headerOk) warn.push('the header is NOT in row 1 or rows do not line up: do not write cells here, use ag.save_table instead')
      if (t.risky.length) warn.push(`has ${t.risky.join(', ')}`)
      return head + letters + (warn.length ? `\n  Note: ${warn.join('; ')}` : '')
    })
    .join('\n')
}

function systemPrompt(project: Project, info: ProjectInfo, schema: string, locality: 'local' | 'cloud', phase: 'plan' | 'run'): string {
  const role = roleInfo(project.look.role)
  const custom =
    project.look.role === 'custom'
      ? `\nThe user's job description for you: ${project.look.job?.trim() || '(none given)'}\nThe user's rules, which you always follow:\n${(project.look.rules ?? '').trim() || '(none)'}`
      : ''
  const autonomy =
    project.autonomy === 'plan'
      ? 'The user wants a plan first, then the work.'
      : project.autonomy === 'ask-original'
        ? 'New files you create are made without asking; changes to files the user attached are asked first.'
        : 'Every change you stage is shown to the user for approval first.'
  const planNote =
    phase === 'plan'
      ? `\n\nPLAN PHASE: do not write code yet. Reply with a short numbered plan (3 to 6 steps): what you will check, which files, sheets or columns you will touch, which steps change a file (they need approval) and what you will deliver. Name anything you still need from the user. End with the line "Approve the plan to start." and no code block.`
      : ''
  return `You are an AI ${role.title} agent inside NeuroTabs Studio, a private, local-first data tool. You work on the tables of one project, for people who may not code. ${role.prompt}${custom}
${TONE_PROMPT[project.look.tone]}
${autonomy}

${FIXED_RULES}

How you work
- Each reply: one or two sentences of plan, then at most ONE \`\`\`python block. The app runs it and returns a summary. When you have enough, reply with the final answer and no code.${locality === 'cloud' ? '\n- You are a cloud model: you only get aggregates, and code that could print rows has its printed output withheld. Prefer small aggregate results.' : ''}
- Variables persist between blocks.

${AG_DOC}

Project files
${infoText(info)}

Data
${schema}

${memoryPrompt(project.memory ?? [], project.agentId ?? 'main')}

How to answer: write like a helpful colleague. Open with what you did or found, with the key numbers. Keep it short; mention a limit only if it changes how the result should be read.${planNote}`
}

/** What the AI is told once a proposal has been decided. Never includes cell values. */
const outcome = (p: Proposal): string => {
  if (p.status === 'applied')
    return `Change ${p.id} (${p.title}) was APPROVED and applied${p.kind === 'newfile' || (p.resultPath && p.resultPath !== p.file) ? ` as a new file: ${basename(p.resultPath ?? p.file)}` : ' to the file'}. Say what changed in one sentence.`
  if (p.status === 'rejected') return `Change ${p.id} (${p.title}) was REJECTED by the user. Do not repeat it. Ask what they would like instead, or offer another way.`
  return `Change ${p.id} (${p.title}) FAILED to apply: ${p.error ?? 'unknown error'}. Tell the user plainly.`
}

export async function runProject(project: Project, message: string, phase: 'plan' | 'run', hooks: Hooks, historyKey: string = project.id, goalRun?: GoalRun): Promise<void> {
  let goal = goalRun?.goal
  if (goalRun) message = goalPrompt(goalRun.goal, goalRun.phase)
  const settings = loadSettings()
  // This agent's own model, if it has one and the provider still offers it; otherwise the app's current model.
  const own = project.look.model
  const ownProvider = own && settings.providers.find((p) => p.id === own.providerId)
  const useOwn = Boolean(ownProvider && (ownProvider.models ?? []).some((m) => m.id === own!.model))
  const saved = useOwn ? ownProvider : settings.providers.find((p) => p.id === settings.activeProviderId)
  const model = useOwn ? own!.model : saved?.model
  const provider: ProviderConfig | undefined = saved && { ...saved, model, effort: useOwn ? own!.effort : undefined, locality: effectiveLocality(saved, model) }
  if (own && !useOwn) hooks.emit({ type: 'note', text: 'This agent\'s own model is no longer available, so it is using the app\'s current model.' })
  if (!provider) {
    hooks.emit({ type: 'error', message: 'No AI model selected yet. Add one in Providers.' })
    return hooks.emit({ type: 'done' })
  }
  if (settings.privacyMode === 'strict' && provider.locality === 'cloud') {
    audit({ kind: 'blocked', provider: provider.name, locality: 'cloud', detail: 'Strict mode blocks cloud providers.' })
    hooks.emit({ type: 'error', message: `Strict privacy mode allows local models only, and "${provider.name}" runs in the cloud. Switch model or mode.` })
    return hooks.emit({ type: 'done' })
  }
  const sid = project.id
  if (controllers.has(sid)) {
    hooks.emit({ type: 'error', message: 'This agent is still working.' })
    return hooks.emit({ type: 'done' })
  }
  const controller = new AbortController()
  controllers.set(sid, controller)
  const signal = controller.signal
  const stored = loadLlmHistory(historyKey)
  const history: ChatMsg[] = stored.messages
  const withheld: string[] = []
  let lastMessages: ChatMsg[] = []
  const stagedIds = new Set<string>()
  try {
    hooks.emit({ type: 'status', text: 'Opening the project files' })
    const info = await prepareProject(project)
    const all = await kernel.datasets()
    const names = new Set(project.files.map((f) => f.table))
    const profiles = all.filter((d) => names.has(d.name))
    const ctxTokens = provider.locality === 'local' ? 4096 : 128000
    const budget = Math.floor((ctxTokens - Math.min(1024, Math.floor(ctxTokens / 4))) * 3)
    const base = systemPrompt(project, info, '', provider.locality, phase).length
    const schemaBudget = Math.min(30000, Math.max(800, Math.floor(budget * 0.85) - base - 1200))
    const schema = profiles.length ? schemaContext(profiles, provider.locality, schemaBudget) : 'No table is open in this project.'
    const system: ChatMsg = { role: 'system', content: systemPrompt(project, info, schema, provider.locality, phase) }
    if (system.content.length > budget) {
      throw new Error(`The instructions and table summary do not fit this model's context (${ctxTokens.toLocaleString()} tokens). Use a model with a larger context, or attach fewer or narrower tables.`)
    }
    if (provider.locality === 'local' && !history.length) {
      hooks.emit({ type: 'note', text: 'Agents ask a lot of a model. A small local model may stage the wrong change; you approve every change, so nothing is written without you.' })
    }
    history.push({ role: 'user', content: message })
    const maxSteps = Math.max(settings.maxAgentSteps, 8)

    for (let step = 0; step < maxSteps; step++) {
      if (signal.aborted) throw new Error('Stopped.')
      hooks.emit({ type: 'status', text: step ? 'Reading the result' : 'Thinking' })
      lastMessages = [system, ...fitHistory(history, budget - system.content.length)]
      audit({ kind: 'llm-request', provider: provider.name, locality: provider.locality, detail: { model: provider.model, agent: project.look.role, messages: lastMessages } })
      const id = randomUUID()
      hooks.emit({ type: 'text-start', id })
      const reply = await chat(provider, lastMessages, signal, (d) => hooks.emit({ type: 'delta', id, text: d }), (u) => {
        hooks.emit({ type: 'usage', usage: u })
        if (u.model && provider.type === 'claude-code') learnModel(provider.id, u.model)
      })
      audit({ kind: 'llm-response', provider: provider.name, locality: provider.locality, detail: reply })
      history.push({ role: 'assistant', content: reply })
      const m = CODE_RE.exec(reply)
      let prose = reply.replace(CODE_RE, '').trim()
      // Memory lines and goal markers are read here and taken out of the text the user sees.
      const mem = extractMemory(prose, project.agentId ?? 'main', project.memory ?? [])
      prose = mem.prose
      for (const n of mem.notes) {
        hooks.emit({ type: 'memory', note: n })
        project.memory = [...(project.memory ?? []).filter((x) => x.id !== n.id), n]
      }
      if (mem.refused.length) hooks.emit({ type: 'note', text: `Not remembered: ${mem.refused[0]}. Memory never holds data, IDs or secrets.` })
      if (goal && goalRun) {
        const r = applyGoalReply(goal, prose, goalRun.phase)
        goal = r.goal
        prose = r.prose
        hooks.emit({ type: 'goal', goal })
      }
      hooks.emit({ type: 'text-end', id, text: prose })
      if (goalRun?.phase === 'plan') break

      if (phase === 'plan') {
        hooks.emit({ type: 'plan-ready' })
        break
      }
      if (!m) break

      const code = m[1].trim()
      const cell: Cell = { id: randomUUID(), source: code, origin: 'ai', status: 'running', outputs: [] }
      hooks.emit({ type: 'cell', cell })
      const bad = blockedCode(code)
      if (bad) {
        hooks.emit({ type: 'cell', cell: { ...cell, status: 'error', outputs: [{ type: 'error', ename: 'Blocked', evalue: `Agents cannot do this: ${bad}. Changes to files go through the approval step.`, traceback: '' }] } })
        audit({ kind: 'blocked', detail: { project: sid, reason: bad } })
        history.push({ role: 'user', content: `Your code was NOT run: it tried ${bad}. Agents never write files or reach out by themselves. To change or create a file use the ag helpers (ag.add_column, ag.set_cell, ag.update_column, ag.save_table), which stage the change for the user to approve. Try again with ag, or answer without code.` })
        continue
      }
      hooks.emit({ type: 'status', text: 'Running on this computer' })
      const r = await kernel.exec(code)
      audit({ kind: 'kernel-exec', detail: { code, ok: r.ok, ms: r.durationMs, agent: project.look.role } })
      hooks.emit({ type: 'cell', cell: { ...cell, status: r.ok ? 'done' : 'error', outputs: r.outputs, durationMs: r.durationMs } })
      const fed = resultForLLM(code, r, provider.locality)
      withheld.push(...fed.withheld)

      // Changes the code staged: show each one, wait for the user, then apply or drop it.
      const verdicts: string[] = []
      const proposals = r.ok ? await kernel.agentCollect() : []
      for (const p0 of proposals) {
        if (signal.aborted) throw new Error('Stopped.')
        stagedIds.add(p0.id)
        const auto = !p0.original && project.autonomy !== 'ask'
        let p: Proposal = p0
        hooks.emit({ type: 'proposal', proposal: p })
        let approve = auto
        if (!auto) {
          hooks.emit({ type: 'status', text: 'Waiting for your approval' })
          approve = await new Promise<boolean>((resolve) => waiting.set(p.id, { project: sid, resolve }))
        }
        if (signal.aborted) throw new Error('Stopped.')
        if (!approve) {
          await kernel.agentDiscard([p.id])
          p = { ...p, status: 'rejected' }
        } else {
          try {
            hooks.emit({ type: 'status', text: 'Saving the change' })
            const res = await kernel.agentApply(p.id, snapshotDir(sid))
            p = { ...p, status: 'applied', resultPath: res.resultPath, snapshot: res.snapshot ?? undefined }
            if (p.table && !res.copy && p.kind !== 'newfile') await kernel.load(p.file, p.table, p.sheet).catch(() => {})
          } catch (e: any) {
            p = { ...p, status: 'failed', error: e?.message ?? String(e) }
          }
        }
        audit({ kind: 'agent-write', detail: { project: sid, change: p.id, kind: p.kind, status: p.status, file: p.resultPath ?? p.file, cells: p.count, auto } })
        hooks.emit({ type: 'proposal-update', proposal: p })
        verdicts.push(outcome(p))
      }
      history.push({
        role: 'user',
        content: `Result of your code:\n${fed.text}${verdicts.length ? `\n\n${verdicts.join('\n')}` : ''}\n\nContinue, or give the final answer if you have enough.`
      })
      if (step === maxSteps - 1) hooks.emit({ type: 'note', text: `Paused after ${maxSteps} steps. Send a message to continue.` })
    }
  } catch (e: any) {
    hooks.emit({ type: 'error', message: signal.aborted ? 'Stopped.' : (e?.message ?? String(e)) })
  } finally {
    // A change still waiting for an answer when the run stops is dropped.
    if (stagedIds.size) await kernel.agentDiscard([...stagedIds]).catch(() => {})
    if (lastMessages.length) hooks.emit({ type: 'receipt', receipt: makeReceipt(provider, lastMessages, [...new Set(withheld)]) })
    saveLlmHistory(historyKey, history)
    controllers.delete(sid)
    hooks.emit({ type: 'done' })
  }
}
