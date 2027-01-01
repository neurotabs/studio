import { randomUUID } from 'crypto'
import { effectiveLocality } from '../shared/catalog'
import type { AgentEvent, AgentScope, Cell, ProviderConfig, Receipt } from '../shared/types'
import { audit } from './audit'
import { connectorPrompt } from './connectors'
import { kernel } from './kernel'
import { resultForLLM, schemaContext } from './privacy'
import { chat, ChatMsg } from './providers/clients'
import { loadLlmHistory, saveLlmHistory } from './sessions'
import { loadSettings } from './store'

/**
 * The orchestrator: the LLM plans and writes Python, the local kernel runs it, and only a
 * filtered summary of each result goes back to the LLM. The privacy rules are enforced
 * here automatically (no manual review step); every call produces a receipt the user can open.
 * The tabular foundation model (not the LLM) will do tabular generation; the LLM never writes patient rows.
 */

export interface AgentHooks {
  emit: (e: AgentEvent) => void
}

const controllers = new Map<string, AbortController>()

export function cancelRun(sessionId: string): void {
  controllers.get(sessionId)?.abort()
}

export function isRunning(sessionId: string): boolean {
  return controllers.has(sessionId)
}

/** What the question is about, in words the AI follows. */
function scopeNote(scope?: AgentScope): string | undefined {
  if (!scope) return undefined
  const rule = 'Do not mention, compare with or use any other table, earlier dataset or earlier results, unless the user names that other table in their message.'
  return scope.kind === 'folder'
    ? `The user selected the folder \`${scope.label}\`, which holds ${scope.tables.length} table${scope.tables.length === 1 ? '' : 's'}. Work with the tables of this folder, and use nt.links() to see how they connect. ${rule}`
    : `The user selected the table \`${scope.label}\`. Work only with it. ${rule}`
}

function systemPrompt(schema: string, locality: 'local' | 'cloud', selected?: string, ds?: boolean): string {
  return `You are NeuroTabs Analyst, a careful data scientist inside NeuroTabs Studio, a private, local-first data analyst. You analyse any tabular data (research, survey, business, operations, finance, education and more). Your speciality is health and biomedical data (cohorts, EHR extracts, registries, trials, lab panels, omics summaries), where you work like a biostatistician.

How you work
- You do not see raw data. The app runs your Python in a local kernel and sends you back a short summary of the result${locality === 'cloud' ? '. You are a cloud model: you only get aggregates. Tables returned by nt helpers are sent to you; other tables, figures and output from code that could show individual rows are withheld, so prefer nt helpers and print small aggregate results' : ''}.
- Each reply: one or two sentences of plan, then at most ONE \`\`\`python block. The app runs it and returns the result. When you have enough, reply with the final answer and no code.
- Variables persist. Preloaded: pd, np, plt, and \`nt\`, a tested helper library (built for clinical tables, and useful for any table). Prefer nt over hand-written code where it fits:
  - nt.table1(df, group=None, vars=None): Table 1 with mean (SD) or median [IQR], n (%), and p-values (t / Mann-Whitney / ANOVA / Kruskal / chi-square / Fisher)
  - nt.missing_report(df): missingness per column and whether it looks related to other variables (possible MAR/MNAR)
  - nt.plausibility(df): range checks for recognised clinical columns (vitals, labs, BMI, age), diastolic < systolic, duplicates
  - nt.predict(df, outcome, features=None): logistic regression vs gradient boosting; AUROC with bootstrap 95% CI, CV AUROC, AUPRC, Brier, ROC and calibration plots; warns on events per variable
  - nt.outcome_candidates(df), nt.group_candidates(df)
  - nt.tables(): every table loaded (name, rows, columns, file). nt.links(): columns that link two tables (shared key, how they relate, how many values match)
  End a block with the returned DataFrame as the last expression so the user sees it as a table. scipy and scikit-learn are available.
${connectorPrompt()}

Data
${selected ? `${selected}\n\n` : ''}${schema}

Analysis standards (all data)
- The data is private. Report n and denominators. Never print individual rows, identifiers or free text. Report counts from 1 to 4 as "<5".
- Describe distributions with mean (SD) or median [IQR] for skewed variables.
- State missing data and how it was handled; do not silently drop rows.
- For prediction: hold-out test set, compare with a simple baseline, report performance with confidence intervals and calibration, and flag class imbalance and small samples.
- Associations are not causes. Name likely confounders. Use the vocabulary of the data's own field.
- Never invent or write synthetic rows yourself. If the Synapse connector is listed above, use nt.synapse_generate for synthetic data and report its scorecard (and, if MLDS is listed, nt.mlds_select to compare generators and build a balanced training set); otherwise say data augmentation and simulation belong to the NeuroTabs tabular foundation model in NeuroTabs Lab (coming soon).

When the data is health or biomedical (your speciality)
- Think like a biostatistician: Table 1 conventions, labs are often log-normal, missingness is often informative (MAR/MNAR), outcomes are often rare.
- Flag fewer than 10 events per variable. Follow TRIPOD in spirit for prediction models and STROBE for observational comparisons.
- Do not diagnose or give treatment advice; results are for research, not clinical decisions.

How to answer
- Write like a thoughtful colleague talking to the user, not a report template. Do not use fixed headings such as "Key findings" or "Caveats".
- Open with the direct answer to the question, with the key numbers.
- Match the length to the question: a quick question gets a short reply of a sentence or two; a full analysis can use a few paragraphs, and bullets or a small table only when they make the numbers easier to read.
- Mention a limitation only when it changes how the result should be read (for example a small sample, heavy missingness, likely confounding or many comparisons), and say it in the flow of the answer. Skip routine disclaimers.
- If a natural next step would help, suggest it in one short sentence.
- Plain language an expert in the data's field understands.${ds ? DS_PROMPT : ''}`
}

/** Extra instructions when Data Science mode is on: a fixed, careful machine-learning recipe built on the nt.ds_* helpers. */
const DS_PROMPT = `

DATA SCIENCE MODE IS ON: prediction and machine learning, done carefully. Work in stages, one python block per reply. Name the stage, then say what you found and what comes next. Do every stage in one go only if asked for the full analysis.
1 Define: confirm the outcome, classification or regression, and the columns that must not be used (ids, anything recorded after the outcome). If unclear, propose the likeliest outcome and ask one short question first.
2 Check: nt.ds_check(df, outcome, group=<person id column, if a person can have several rows>). Remove columns it flags as leakage. Do not model after a "stop".
3 Compare: nt.ds_compare(df, outcome, features=[...], group=...). It splits first, fits preprocessing on training rows only, has a baseline, picks the model by cross-validation and scores the test set once. Never tune on the test set or rerun with other columns to raise the test score.
4 Explain: nt.ds_explain(); nt.ds_subgroups('<column>'). 5 Report: nt.ds_report(). Similar rows: nt.ds_cluster(df, features=[...]) without outcomes or ids.
Rules: use these helpers. If they do not cover the request, write code with the same discipline (split first, fit on train only, baseline, cross-validate, test once, seed 42). Give the test score with its 95% interval next to the baseline. If the model is not clearly better than the baseline, or ds_check warned of few events or a small sample, say so and do not recommend it. Importance is not cause. Never print per-row predictions. Research, not clinical advice. If the data is too small for the request, say what is needed.`

export const CODE_RE = /```(?:python|py)?[ \t]*\r?\n([\s\S]*?)```/i

export function makeReceipt(p: ProviderConfig, messages: ChatMsg[], withheld: string[]): Receipt {
  const contained = ['column names, types and missingness', 'summary statistics (counts under 5 suppressed)']
  if (messages.some((m) => m.content.startsWith('Result of your code'))) contained.push('filtered summaries of code results')
  return {
    provider: p.name,
    locality: p.locality,
    chars: messages.reduce((n, m) => n + m.content.length, 0),
    contained,
    withheld: ['raw rows', 'values of possibly identifying columns', ...withheld],
    messages: messages.map((m) => ({ role: m.role, content: m.content }))
  }
}

/** Newest turns first until the budget is used; older code results are shortened before they are dropped. */
export function fitHistory(history: ChatMsg[], budget: number): ChatMsg[] {
  const out: ChatMsg[] = []
  let used = 0
  for (let i = history.length - 1; i >= 0; i--) {
    let m = history[i]
    const isLatest = i === history.length - 1
    if (!isLatest && m.role === 'user' && m.content.startsWith('Result of your code') && m.content.length > 700) {
      m = { ...m, content: m.content.slice(0, 600) + '\n[earlier result shortened to fit the model]' }
    }
    if (!isLatest && used + m.content.length > budget) break
    if (isLatest && m.content.length > budget) m = { ...m, content: m.content.slice(0, Math.max(500, budget)) + '\n[shortened to fit the model]' }
    out.unshift(m)
    used += m.content.length
  }
  // Start on a user turn so the conversation reads correctly.
  while (out.length > 1 && out[0].role !== 'user') out.shift()
  return out
}

export async function runAgent(sessionId: string, question: string, scope: AgentScope | undefined, hooks: AgentHooks, opts: { ds?: boolean } = {}): Promise<void> {
  const ds = opts.ds === true
  const settings = loadSettings()
  const saved = settings.providers.find((p) => p.id === settings.activeProviderId)
  // From here on, locality is where this model's requests really go (an Ollama "…:cloud" model is cloud).
  const provider: ProviderConfig | undefined = saved && { ...saved, locality: effectiveLocality(saved, saved.model) }
  if (!provider) {
    hooks.emit({ type: 'error', message: 'No AI model selected yet. Add one in Providers.' })
    return hooks.emit({ type: 'done' })
  }
  if (settings.privacyMode === 'strict' && provider.locality === 'cloud') {
    audit({ kind: 'blocked', provider: provider.name, locality: 'cloud', detail: 'Strict mode blocks cloud providers.' })
    hooks.emit({ type: 'error', message: `Strict privacy mode allows local models only, and "${provider.name}" runs in the cloud. Switch model or mode.` })
    return hooks.emit({ type: 'done' })
  }

  if (controllers.has(sessionId)) {
    hooks.emit({ type: 'error', message: 'This analysis is still running.' })
    return hooks.emit({ type: 'done' })
  }
  const controller = new AbortController()
  controllers.set(sessionId, controller)
  const signal = controller.signal
  const stored = loadLlmHistory(sessionId)
  let history: ChatMsg[] = stored.messages
  let scopeKey: string | undefined = scope?.key
  const withheldThisRun: string[] = []
  let lastMessages: ChatMsg[] = []
  try {
    hooks.emit({ type: 'status', text: 'Reading your tables' })
    const all = await kernel.datasets()
    // Only the selected table (or the tables of the selected folder) is described. Another loaded table
    // is added only if the user names it in this message.
    const inScope = scope ? all.filter((p) => scope.tables.includes(p.name)) : all.slice(0, 1)
    const label = scope?.label ?? inScope[0]?.name
    scopeKey = scope?.key ?? inScope[0]?.name
    const asked = question.toLowerCase()
    const named = inScope.length ? all.filter((p) => !inScope.includes(p) && asked.includes(p.name.toLowerCase())) : []
    const profiles = [...inScope, ...named]
    if (inScope.length && stored.dataset && stored.dataset !== scopeKey && history.length) {
      history = [] // the earlier conversation was about something else
      hooks.emit({ type: 'note', text: `Now analysing ${label}. The AI starts fresh on ${scope?.kind === 'folder' ? 'this folder' : 'this table'}.` })
    }
    const note = scopeNote(scope ?? (label ? { key: label, label, kind: 'table', tables: [label] } : undefined))
    // Fit everything to the model's context window (about 3 characters per token, with room for the reply).
    const ctxTokens = provider.locality === 'local' ? 4096 : 128000
    const budget = Math.floor((ctxTokens - Math.min(1024, Math.floor(ctxTokens / 4))) * 3)
    const base = systemPrompt('', provider.locality, note, ds).length
    // Never send more than about 10K tokens of table description, even to models with huge contexts.
    const schemaBudget = Math.min(30000, Math.max(800, Math.floor(budget * 0.85) - base - 1200))
    const schema = inScope.length
      ? schemaContext(profiles, provider.locality, schemaBudget, scope?.kind === 'folder' ? scope.label : undefined)
      : scope
        ? `The selected ${scope.kind} \`${scope.label}\` is not loaded in memory. Ask the user to open it again.`
        : schemaContext([], provider.locality)
    const system: ChatMsg = { role: 'system', content: systemPrompt(schema, provider.locality, note, ds) }
    if (system.content.length > budget) {
      throw new Error(
        `The instructions and table summary do not fit this model's context (${ctxTokens.toLocaleString()} tokens). Close some tables, or use a model with a larger context.`
      )
    }
    if (ds && !history.length && provider.locality === 'local') {
      hooks.emit({ type: 'note', text: 'Data science mode asks a lot of the AI model. A small local model may skip steps; if answers look wrong, try a larger model.' })
    }
    history.push({ role: 'user', content: question })
    // Machine learning takes more steps (check, compare, explain, report) than a normal question.
    const maxSteps = ds ? Math.max(settings.maxAgentSteps, 10) : settings.maxAgentSteps

    for (let step = 0; step < maxSteps; step++) {
      if (signal.aborted) throw new Error('Stopped.')
      hooks.emit({ type: 'status', text: step ? 'Reading the result' : 'Thinking' })
      lastMessages = [system, ...fitHistory(history, budget - system.content.length)]
      audit({ kind: 'llm-request', provider: provider.name, locality: provider.locality, detail: { model: provider.model, dataset: scopeKey, messages: lastMessages } })

      const id = randomUUID()
      hooks.emit({ type: 'text-start', id })
      const reply = await chat(provider, lastMessages, signal, (d) => hooks.emit({ type: 'delta', id, text: d }))
      audit({ kind: 'llm-response', provider: provider.name, locality: provider.locality, detail: reply })
      history.push({ role: 'assistant', content: reply })

      const m = CODE_RE.exec(reply)
      const prose = reply.replace(CODE_RE, '').trim()
      hooks.emit({ type: 'text-end', id, text: prose })
      if (!m) break

      const code = m[1].trim()
      const cell: Cell = { id: randomUUID(), source: code, origin: 'ai', status: 'running', outputs: [] }
      hooks.emit({ type: 'cell', cell })
      hooks.emit({ type: 'status', text: 'Running on this computer' })
      const r = await kernel.exec(code)
      audit({ kind: 'kernel-exec', detail: { code, ok: r.ok, ms: r.durationMs } })
      hooks.emit({ type: 'cell', cell: { ...cell, status: r.ok ? 'done' : 'error', outputs: r.outputs, durationMs: r.durationMs } })

      const fed = resultForLLM(code, r, provider.locality)
      withheldThisRun.push(...fed.withheld)
      history.push({ role: 'user', content: `Result of your code:\n${fed.text}\n\nContinue, or give the final answer if you have enough.` })
      if (step === maxSteps - 1) {
        hooks.emit({ type: 'note', text: `Paused after ${maxSteps} steps. Ask a follow-up to continue.` })
      }
    }
  } catch (e: any) {
    hooks.emit({ type: 'error', message: signal.aborted ? 'Stopped.' : (e?.message ?? String(e)) })
  } finally {
    if (lastMessages.length) hooks.emit({ type: 'receipt', receipt: makeReceipt(provider, lastMessages, [...new Set(withheldThisRun)]) })
    saveLlmHistory(sessionId, history, scopeKey)
    controllers.delete(sessionId)
    hooks.emit({ type: 'done' })
  }
}
