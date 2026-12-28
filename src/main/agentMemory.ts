import { randomUUID } from 'crypto'
import type { Goal, MemoryNote } from '../shared/agents'

/** Memory and goals: what the agent may keep, and how its replies are read. Everything here is plain text on this computer. */

/** Reject anything that looks like table rows, personal data or a secret. Memory holds methods and meanings, not data. */
export function memorySafe(text: string): string | null {
  const t = text.trim()
  if (t.length < 6) return 'too short'
  if (t.length > 300) return 'too long'
  if ((t.match(/\d[\d.,/-]*/g) ?? []).length > 4) return 'it has many numbers, like data rows'
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return 'it has an email address'
  if (/\b(sk-|api[_ -]?key|password|passwd|secret|token)\b/i.test(t)) return 'it mentions a key or password'
  if (/\b\d{9,}\b/.test(t)) return 'it has a long number (an ID?)'
  return null
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Pull REMEMBER / PLAYBOOK lines out of a reply. Returns the reply without them and the notes to propose. */
export function extractMemory(reply: string, agentId: string, existing: MemoryNote[]): { prose: string; notes: MemoryNote[]; refused: string[] } {
  const notes: MemoryNote[] = []
  const refused: string[] = []
  const prose = reply
    .split('\n')
    .filter((line) => {
      const m = /^\s*(REMEMBER|PLAYBOOK)\s*:\s*(.+)$/i.exec(line)
      if (!m) return true
      const playbook = m[1].toUpperCase() === 'PLAYBOOK'
      let title: string | undefined
      let body = m[2].trim()
      if (playbook) {
        const parts = body.split(/\s*[|—]\s*/)
        if (parts.length > 1) [title, body] = [parts[0], parts.slice(1).join('. ')]
      }
      const why = memorySafe(body)
      if (why) {
        refused.push(why)
        return false
      }
      const dup = existing.find((n) => n.agentId === agentId && norm(n.text) === norm(body))
      if (dup) {
        notes.push({ ...dup, seen: dup.seen + 1 })
      } else if (!notes.some((n) => norm(n.text) === norm(body))) {
        notes.push({ id: randomUUID(), agentId, kind: playbook ? 'playbook' : 'fact', title, text: body, at: new Date().toISOString(), status: 'proposed', seen: 1 })
      }
      return false
    })
    .join('\n')
    .trim()
  return { prose, notes, refused }
}

export function memoryPrompt(notes: MemoryNote[], agentId: string): string {
  const mine = notes.filter((n) => n.agentId === agentId && n.status === 'kept')
  const facts = mine.filter((n) => n.kind === 'fact')
  const books = mine.filter((n) => n.kind === 'playbook')
  const body = [
    facts.length ? `Things you know about this project (from earlier sessions, kept by the user):\n${facts.map((n) => `- ${n.text}`).join('\n')}` : '',
    books.length ? `Playbooks you follow when the job matches:\n${books.map((n) => `- ${n.title ? n.title + ': ' : ''}${n.text}`).join('\n')}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')
  const how = `Memory: when you learn something lasting that the user would want next time (what a column means, a rule they stated, a preferred format, a method that worked), add one line at the very end of your reply: "REMEMBER: <one plain sentence>". For a repeatable recipe: "PLAYBOOK: <short title> | <the steps in one or two sentences>". Never put data values, names of people, IDs, emails, keys or passwords in memory. The user reviews every line before it is kept.`
  return `${body ? body.slice(0, 3000) + '\n\n' : ''}${how}`
}

export function goalPrompt(g: Goal, phase: 'plan' | 'step'): string {
  const head = `GOAL (worked on across sessions)\nOutcome: ${g.outcome}\nDone when:\n${g.doneWhen.map((d, i) => `${i + 1}. ${d}`).join('\n') || '(not given)'}\nConstraints: ${g.constraints || '(none)'}${g.deadline ? `\nDeadline: ${g.deadline}` : ''}`
  if (phase === 'plan')
    return `${head}\n\nTurn this goal into a checklist of 3 to 8 steps. Reply with one line per step, each starting with "STEP: ". Mark steps that change a file with "(needs approval)". Do not run any code or change anything now. If something is unclear, reply with one line "BLOCKED: <your question>" instead.`
  const left = g.steps.map((s, i) => `${i + 1}. [${s.done ? 'x' : ' '}] ${s.text}`).join('\n')
  return `${head}\n\nChecklist so far:\n${left}\n\nWork on the next open step only. Read-only work (profiling, checks, summaries) you may just do; anything that changes or creates a file must go through the ag helpers so the user approves it. When a step is finished, write "STEP DONE: <number>". If you are stuck or need a decision, write "BLOCKED: <one specific question>". When you think the goal is complete, run each "done when" check with a real computation and write one line per check: "CHECK <number>: PASS - <short evidence>" or "CHECK <number>: FAIL - <why>". Do not say the goal is done unless every check passes.`
}

/** Read the goal markers in a reply and return the updated goal. */
export function applyGoalReply(g: Goal, reply: string, phase: 'plan' | 'step'): { goal: Goal; prose: string } {
  const goal: Goal = { ...g, steps: g.steps.map((s) => ({ ...s })), checks: [...g.checks], log: [...g.log], runs: g.runs + 1 }
  const now = new Date().toISOString()
  const planned: string[] = []
  const prose = reply
    .split('\n')
    .filter((line) => {
      let m: RegExpExecArray | null
      if ((m = /^\s*STEP\s*:\s*(.+)$/i.exec(line)) && phase === 'plan') return planned.push(m[1].trim()), false
      if ((m = /^\s*STEP DONE\s*:\s*(\d+)/i.exec(line))) {
        const s = goal.steps[Number(m[1]) - 1]
        if (s && !s.done) {
          s.done = true
          goal.log.push({ at: now, text: `Done: ${s.text}` })
        }
        return false
      }
      if ((m = /^\s*BLOCKED\s*:\s*(.+)$/i.exec(line))) {
        goal.status = 'blocked'
        goal.question = m[1].trim()
        goal.log.push({ at: now, text: `Blocked: ${goal.question}` })
        return false
      }
      if ((m = /^\s*CHECK\s*(\d+)\s*:\s*(PASS|FAIL)\s*[-–:]?\s*(.*)$/i.exec(line))) {
        const i = Number(m[1]) - 1
        const text = goal.doneWhen[i]
        if (text) {
          goal.checks = goal.checks.filter((c) => c.text !== text)
          goal.checks.push({ text, pass: m[2].toUpperCase() === 'PASS', evidence: m[3].trim().slice(0, 200) })
        }
        return false
      }
      return true
    })
    .join('\n')
    .trim()
  if (phase === 'plan' && planned.length) {
    goal.steps = planned.slice(0, 8).map((text) => ({ text, done: false }))
    goal.status = 'planned'
    goal.question = undefined
    goal.log.push({ at: now, text: `Plan with ${goal.steps.length} steps proposed` })
  } else if (goal.status !== 'blocked') {
    goal.status = 'active'
    goal.question = undefined
  }
  // Done is checked, not claimed: every "done when" must have a passing check, and every step must be done.
  const allChecked = goal.doneWhen.length > 0 && goal.doneWhen.every((d) => goal.checks.some((c) => c.text === d && c.pass))
  if (phase === 'step' && goal.status !== 'blocked' && allChecked && goal.steps.every((s) => s.done)) {
    goal.status = 'done'
    goal.log.push({ at: now, text: 'All checks passed. Goal done.' })
  }
  return { goal, prose }
}
