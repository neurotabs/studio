import { useEffect, useRef, useState } from 'react'
import { catalogFor, effectiveLocality, EFFORT_LEVELS, modelLabel, prettyClaude } from '@shared/catalog'
import type { AgentModel } from '@shared/agents'
import type { ModelUsage, Settings } from '@shared/types'
import { ICheck, ICloud, IChevron, ILock } from './Icons'
import { ProviderIcon } from './ProviderIcon'

interface Props {
  settings: Settings
  /** This agent's own model, or undefined to follow the app's model. */
  value: AgentModel | undefined
  onChange: (m: AgentModel | undefined) => void
  usage?: ModelUsage | null
  goProviders: () => void
  goModels: () => void
}

const kfmt = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n))

/** The model button for one agent. Shows the exact model name with its effort, and how much of the context is used (only when the provider reports it). */
export function AgentModelPicker({ settings, value, onChange, usage, goProviders, goModels }: Props): JSX.Element {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const strict = settings.privacyMode === 'strict'
  const appProvider = settings.providers.find((p) => p.id === settings.activeProviderId)
  const ownProvider = value && settings.providers.find((p) => p.id === value.providerId)
  const valid = Boolean(ownProvider && (ownProvider.models ?? []).some((m) => m.id === value!.model))
  const provider = valid ? ownProvider : appProvider
  const model = valid ? value!.model : appProvider?.model
  const effort = valid ? value!.effort : undefined
  const loc = provider && model ? effectiveLocality(provider, model) : 'cloud'

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  // The exact name the provider reported beats "Sonnet (latest)".
  const real = usage?.model && provider?.type === 'claude-code' && (model === 'sonnet' || model === 'opus' || model === 'haiku') ? prettyClaude(usage.model) : undefined
  const name = model ? real ?? modelLabel(model) : 'Choose a model'
  const ctxPct = usage && usage.limit ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : null
  // Your Claude plan (5-hour window) when Claude Code reports it; otherwise this model's context.
  const planPct = usage?.plan?.fiveHour ? Math.min(100, Math.round(usage.plan.fiveHour.used * 100)) : null
  const pct = planPct ?? ctxPct
  const resets = (t?: number): string => (t ? new Date(t * 1000).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '')
  const tip = [
    usage?.plan?.fiveHour ? `Claude plan, 5-hour window: ${Math.round(usage.plan.fiveHour.used * 100)}% used, resets ${resets(usage.plan.fiveHour.resetsAt)}.` : '',
    usage?.plan?.sevenDay ? `Claude plan, 7-day window: ${Math.round(usage.plan.sevenDay.used * 100)}% used, resets ${resets(usage.plan.sevenDay.resetsAt)}.` : '',
    usage && usage.limit ? `This conversation: ${usage.used.toLocaleString()} of ${usage.limit.toLocaleString()} tokens of the model's context (${ctxPct}%).` : usage ? `${usage.used.toLocaleString()} tokens used in the last reply. This provider does not report a limit.` : '',
    'Numbers come from the provider, after each reply.'
  ].filter(Boolean).join('\n')
  const canEffort = provider?.type === 'claude-code'

  return (
    <div className="mpick-wrap" ref={box}>
      <button type="button" className={`mpick-btn ${open ? 'on' : ''} ${provider && model ? loc : 'none'}`} onClick={() => setOpen((v) => !v)} title={provider && model ? `${provider.name} · ${model}${valid ? ' (this agent\'s own model)' : ' (the app\'s model)'}` : 'Choose a model'}>
        {provider && model ? loc === 'local' ? <ILock size={12} /> : <ICloud size={12} /> : null}
        <span className="mpick-label">
          {name}
          {canEffort && effort ? ` · ${effort}` : ''}
        </span>
        <IChevron size={11} />
      </button>
      {usage && (
        <span
          className={`usage-meter ${pct !== null && pct >= 85 ? 'hot' : ''}`}
          title={tip}
        >
          {pct !== null ? (
            <>
              <span className="usage-bar">
                <i style={{ width: `${pct}%` }} />
              </span>
              {pct}%{planPct !== null ? ' plan' : ' context'}
            </>
          ) : (
            <>{kfmt(usage.used)} tokens</>
          )}
        </span>
      )}
      {open && (
        <div className="mpick">
          <div className="mpick-list">
            <button className={`mpick-row ${!value ? 'sel' : ''}`} onClick={() => (onChange(undefined), setOpen(false))} title="Use whichever model the app is set to">
              <span className="mpick-name">App model{appProvider?.model ? ` (${modelLabel(appProvider.model)})` : ''}</span>
              {!value && <ICheck size={13} />}
            </button>
            {settings.providers.map((p) => {
              const models = (p.models ?? []).filter((m) => m.enabled || (valid && value!.providerId === p.id && value!.model === m.id))
              if (!models.length) return null
              return (
                <div key={p.id}>
                  <div className="mpick-group">
                    <ProviderIcon id={catalogFor(p).id} size={14} />
                    {p.name}
                  </div>
                  {models.map((m) => {
                    const cloud = effectiveLocality(p, m.id) === 'cloud'
                    const sel = valid && value!.providerId === p.id && value!.model === m.id
                    return (
                      <button key={m.id} className={`mpick-row ${sel ? 'sel' : ''}`} disabled={strict && cloud} title={strict && cloud ? 'Strict privacy mode allows models on this computer only' : m.id} onClick={() => (onChange({ providerId: p.id, model: m.id, effort: sel ? value!.effort : undefined }), setOpen(false))}>
                        <span className="mpick-name">{modelLabel(m.id)}</span>
                        <span className={`mpick-tag ${cloud ? 'cloud' : 'local'}`}>{cloud ? 'cloud' : 'local'}</span>
                        {sel && <ICheck size={13} />}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
          {canEffort && valid && (
            <div className="mpick-effort">
              <span className="muted small">Effort</span>
              {EFFORT_LEVELS.map((l) => (
                <button key={l} className={effort === l ? 'on' : ''} onClick={() => onChange({ ...value!, effort: effort === l ? undefined : l })}>
                  {l}
                </button>
              ))}
            </div>
          )}
          <div className="mpick-foot">
            <button onClick={() => (setOpen(false), goProviders())}>Connect a provider</button>
            <button onClick={() => (setOpen(false), goModels())}>Manage models</button>
          </div>
        </div>
      )}
    </div>
  )
}
