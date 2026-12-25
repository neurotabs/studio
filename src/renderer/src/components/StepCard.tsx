import { useEffect, useRef, useState } from 'react'
import type { Cell } from '@shared/types'
import { ICheck, IChevron, ICode, IClose, IPlay } from './Icons'
import { CodeEditor } from './CodeEditor'
import { Outputs } from './Outputs'

/** One analysis step inline in the conversation: what ran, and what it produced. */
export function StepCard({ cell, index, onRun, busy, readOnly }: { cell: Cell; index: number; onRun: (source: string) => void; busy: boolean; readOnly?: boolean }): JSX.Element {
  const [showCode, setShowCode] = useState(false)
  const [draft, setDraft] = useState(cell.source)
  const ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setDraft(cell.source), [cell.source])
  const changed = draft !== cell.source
  const edited = cell.originalSource !== undefined && cell.originalSource !== cell.source
  const run = (): void => {
    if (!draft.trim() || cell.status === 'running' || busy) return
    onRun(draft)
  }
  const running = cell.status === 'running'
  const failed = cell.status === 'error'
  const helper = /\bnt\.(\w+)/.exec(cell.source)?.[1]
  const title = helper ? labelFor(helper) : 'Ran Python'

  return (
    <div id={`step-${cell.id}`} className={`step ${cell.status}`}>
      <button className="step-head" onClick={() => setShowCode((v) => !v)}>
        <span className={`step-icon ${cell.status}`}>{running ? <span className="spinner sm" /> : failed ? <IClose size={12} /> : <ICheck size={12} />}</span>
        <span className="step-title">{running ? `${title}…` : title}</span>
        <span className="step-meta">
          cell {index + 1}{edited ? ' · edited by you' : ''}
          {cell.durationMs !== undefined && !running ? ` · ${(cell.durationMs / 1000).toFixed(2)} s` : ''} · on this computer
        </span>
        <span className="grow" />
        <span className="step-toggle">
          <ICode size={13} /> {showCode ? 'Hide code' : 'Code'}
          <span className={`chev ${showCode ? 'open' : ''}`}>
            <IChevron size={12} />
          </span>
        </span>
      </button>
      <div className={`collapse ${showCode ? 'open' : ''}`}>
        <div>
          <CodeEditor
            ref={ta}
            className="step-code step-edit"
            readOnly={readOnly}
            value={draft}
            onChange={setDraft}
            label={`Code of cell ${index + 1}. You can edit it and run it.`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey)) {
                e.preventDefault()
                run()
              }
              if (e.key === 'Tab') {
                e.preventDefault()
                const t = e.currentTarget
                const at = t.selectionStart
                setDraft(draft.slice(0, at) + '    ' + draft.slice(t.selectionEnd))
                requestAnimationFrame(() => t.setSelectionRange(at + 4, at + 4))
              }
            }}
          />
          {!readOnly && (
          <div className="step-actions">
            <button className="btn sm primary" onClick={run} disabled={!draft.trim() || running || busy} title={busy ? 'Wait for the AI to finish' : 'Run (Shift+Enter)'}>
              <IPlay size={12} /> Run {changed ? 'edited code' : 'again'}
            </button>
            {changed && (
              <button className="btn sm ghost" onClick={() => setDraft(cell.source)}>
                Undo changes
              </button>
            )}
            {cell.originalSource !== undefined && cell.originalSource !== draft && (
              <button className="btn sm ghost" onClick={() => setDraft(cell.originalSource ?? '')} title="Put the AI's code back in the box. Press Run to run it.">
                Restore AI's code
              </button>
            )}
            <span className="muted small grow step-hint">Runs on this computer. The AI sees the new result only if you ask about it.</span>
          </div>
          )}
        </div>
      </div>
      {running && <div className="shimmer" />}
      {cell.outputs.length > 0 && (
        <div className="step-out">
          <Outputs outputs={cell.outputs} name={`neurotabs-cell${index + 1}-${helper ? title.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'chart'}`} />
        </div>
      )}
    </div>
  )
}

function labelFor(helper: string): string {
  return (
    {
      table1: 'Built Table 1',
      missing_report: 'Checked missing data',
      plausibility: 'Checked clinical plausibility',
      predict: 'Trained and evaluated models',
      outcome_candidates: 'Looked for outcome columns',
      group_candidates: 'Looked for grouping columns',
      tabpfn: 'Ran TabPFN',
      medgemma_extract: 'Read notes with MedGemma',
      scgpt_embed: 'Embedded cells with scGPT',
      synapse_generate: 'Generated synthetic data (Synapse)',
      mlds_select: 'Ranked synthetic data (MLDS)'
    }[helper] ?? 'Ran Python'
  )
}
