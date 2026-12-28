import { useEffect, useMemo, useState } from 'react'
import { CATALOG, catalogFor, effectiveLocality, type CatalogEntry } from '@shared/catalog'
import type { DetectedProvider, ProviderConfig, Settings } from '@shared/types'
import { api, errText } from '../api'
import { ConnectDialog } from '../components/ConnectDialog'
import { IPlus, IRefresh } from '../components/Icons'
import { ProviderIcon } from '../components/ProviderIcon'
import { ProviderTabs, type ProviderPage } from '../components/ProviderTabs'
import { RowMenu } from '../components/RowMenu'

interface Props {
  settings: Settings
  setSettings: (s: Settings) => void
  go: (page: ProviderPage) => void
  notify: (text: string) => void
}

type Dialog = { entry: CatalogEntry; mode: 'connect' | 'key'; provider?: ProviderConfig }

const hostOf = (url?: string): string => {
  try {
    return new URL(url ?? '').host
  } catch {
    return ''
  }
}

/** Connect and manage model providers. */
export function Providers({ settings, setSettings, go, notify }: Props): JSX.Element {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [busy, setBusy] = useState<Record<string, string>>({})
  const [detected, setDetected] = useState<DetectedProvider[]>([])

  // Local runtimes that are already running are pointed out in the list.
  useEffect(() => {
    api.detectProviders().then(setDetected).catch(() => {})
  }, [settings.providers.length])

  const connected = useMemo(
    () =>
      [...settings.providers].sort((a, b) => Number(b.id === settings.activeProviderId) - Number(a.id === settings.activeProviderId) || a.name.localeCompare(b.name)),
    [settings.providers, settings.activeProviderId]
  )
  const connectedIds = new Set(connected.map((p) => catalogFor(p).id))
  const popular = CATALOG.filter((c) => c.id === 'custom' || !connectedIds.has(c.id))

  const running = (entry: CatalogEntry): DetectedProvider | undefined =>
    entry.baseUrl ? detected.find((d) => d.kind === 'server' && d.suggestion?.baseUrl === entry.baseUrl) : undefined

  const withBusy = async (p: ProviderConfig, text: string, fn: () => Promise<void>): Promise<void> => {
    setBusy((b) => ({ ...b, [p.id]: text }))
    try {
      await fn()
    } catch (e) {
      notify(errText(e))
    } finally {
      setBusy((b) => {
        const { [p.id]: _, ...rest } = b
        return rest
      })
    }
  }

  const [detecting, setDetecting] = useState(false)
  const detectAll = async (): Promise<void> => {
    setDetecting(true)
    try {
      const r = await api.detectModels()
      setSettings(r.settings)
      const bits = [r.found ? `Found ${r.found} new model${r.found === 1 ? '' : 's'}.` : 'No new models found.']
      if (r.failed.length) bits.push(`Could not reach: ${r.failed.join(', ')}.`)
      if (r.skipped.length) bits.push(`Skipped (Strict mode, cloud): ${r.skipped.join(', ')}.`)
      notify(bits.join(' '))
    } catch (e) {
      notify(errText(e))
    } finally {
      setDetecting(false)
    }
  }

  const test = (p: ProviderConfig): Promise<void> => {
    if (settings.privacyMode === 'strict' && effectiveLocality(p, p.model) === 'cloud') {
      notify('Strict privacy mode: cloud models are not contacted. Change the mode in Privacy to test this one.')
      return Promise.resolve()
    }
    return withBusy(p, 'Testing…', async () => setSettings(await api.testProvider(p.id)))
  }

  // How you sign in. Providers on this computer need no sign-in, so they show only the "on this computer" tag.
  const badgeFor = (p: ProviderConfig, entry: CatalogEntry): string =>
    entry.auth === 'claude-code' ? 'Account' : entry.auth === 'api-key' || p.hasKey ? 'API key' : p.locality === 'local' ? '' : 'Endpoint'

  return (
    <div className="page pv-page">
      <ProviderTabs current="providers" go={go} />
      <div className="pv-titlebar">
        <div>
          <h1 className="pv-title">Providers</h1>
          <p className="muted">Connect and manage model providers</p>
        </div>
        <button className="btn" disabled={detecting || connected.length === 0} onClick={detectAll} title="Ask every connected provider for its current models, so new ones appear without an app update">
          <span className={detecting ? 'spin' : ''} style={{ display: 'inline-grid' }}><IRefresh size={13} /></span> {detecting ? 'Detecting…' : 'Detect models'}
        </button>
      </div>

      <h2>Connected providers</h2>
      <div className="pv-card">
        {connected.length === 0 && <div className="pv-empty">No provider connected yet. Pick one below to get started.</div>}
        {connected.map((p) => {
          const entry = catalogFor(p)
          const on = (p.models ?? []).filter((m) => m.enabled).length
          const total = (p.models ?? []).length
          const t = p.lastTest
          return (
            <div key={p.id} className="pv-row">
              <ProviderIcon id={entry.id} />
              <div className="pv-main">
                <div className="pv-name">
                  {p.name}
                  {badgeFor(p, entry) && <span className="pv-badge">{badgeFor(p, entry)}</span>}
                  {p.id === settings.activeProviderId && <span className="pv-badge on">In use</span>}
                  <span className={`pill ${p.locality}`}>{p.locality === 'local' ? 'on this computer' : 'cloud'}</span>
                </div>
                <div className={`pv-sub ${busy[p.id] ? '' : t ? (t.ok ? 'ok' : 'bad') : ''}`} title={t?.message}>
                  {busy[p.id] ??
                    (t ? `${t.ok ? '✓' : '✕'} ${t.message}` : entry.auth === 'claude-code' ? 'Claude Code CLI' : hostOf(p.baseUrl) || 'Not tested yet')}
                </div>
              </div>
              <button className="pv-link" onClick={() => go('models')} title="Choose models">
                {on} of {total} model{total === 1 ? '' : 's'} on
              </button>
              <RowMenu
                items={[
                  { label: 'Test connection', onClick: () => test(p) },
                  { label: 'Refresh models', onClick: () => withBusy(p, 'Updating models…', async () => setSettings(await api.refreshModels(p.id))) },
                  { label: 'Change API key', hidden: !(entry.auth === 'api-key' || (entry.auth === 'custom' && p.hasKey)), onClick: () => setDialog({ entry, mode: 'key', provider: p }) },
                  {
                    label: 'Disconnect',
                    danger: true,
                    confirm: 'Click again to disconnect',
                    onClick: async () => setSettings(await api.removeProvider(p.id))
                  }
                ]}
              />
            </div>
          )
        })}
      </div>

      <h2>Popular providers</h2>
      <div className="pv-card">
        {popular.map((entry) => {
          const up = running(entry)
          return (
            <div key={entry.id} className="pv-row">
              <ProviderIcon id={entry.id} />
              <div className="pv-main">
                <div className="pv-name">
                  {entry.name}
                  {entry.locality === 'local' && <span className="pill local">on this computer</span>}
                  {entry.badge && <span className="pv-badge accent">{entry.badge}</span>}
                </div>
                <div className="pv-sub">
                  {entry.description}
                  {up && (
                    <span className="ok">
                      {' · '}running{up.models?.length ? `, ${up.models.length} model${up.models.length === 1 ? '' : 's'}` : ''}
                    </span>
                  )}
                </div>
              </div>
              <button className="btn" onClick={() => setDialog({ entry, mode: 'connect' })}>
                <IPlus size={14} /> Connect
              </button>
            </div>
          )
        })}
      </div>
      <p className="muted small pv-foot">
        Cloud providers receive column names, summary statistics and filtered results, never raw rows, and are blocked in Strict privacy mode. Models on this computer
        receive the same, but nothing leaves it.
      </p>

      {dialog && (
        <ConnectDialog
          entry={dialog.entry}
          mode={dialog.mode}
          provider={dialog.provider}
          onClose={() => setDialog(null)}
          onDone={(s, note) => {
            setSettings(s)
            setDialog(null)
            notify(note)
          }}
        />
      )}
    </div>
  )
}
