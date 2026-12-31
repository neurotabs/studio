import { useEffect, useRef, useState } from 'react'
import type { ConnectorConfig, ConnectorId, ConnectorInfo } from '@shared/types'
import { api, errText } from '../api'
import { CONNECTOR_ICON } from '../components/connectorIcons'
import { ICheck, IChevron, IClose, IExternal, IFolder, ILock, IRefresh, ISearch } from '../components/Icons'


function ConnectorCard({ c, onChanged, bare = false }: { c: ConnectorInfo; onChanged: () => Promise<void>; bare?: boolean }): JSX.Element {
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState<ConnectorConfig>(c.config)
  const [log, setLog] = useState<string[]>([])
  const logEnd = useRef<HTMLDivElement>(null)
  useEffect(() => setDraft(c.config), [c.config])
  useEffect(() => logEnd.current?.scrollIntoView({ block: 'nearest' }), [log])

  const save = async (patch: Partial<ConnectorConfig>): Promise<void> => {
    setErr(null)
    try {
      await api.saveConnector(c.id, patch)
      await onChanged()
    } catch (e) {
      setErr(errText(e))
      setDraft(c.config)
    }
  }

  const install = async (): Promise<void> => {
    setBusy('install')
    setErr(null)
    setLog([])
    const off = api.onSetupLog((l) => setLog((x) => [...x.slice(-300), l]))
    const ok = await api.installConnector(c.id).catch(() => false)
    off()
    setBusy(null)
    if (!ok) setErr('Installation did not finish. See the details below.')
    await onChanged()
  }

  const on = c.config.enabled
  const state = !on ? 'off' : c.ready ? 'ready' : 'setup'

  return (
    <div className={`conn ${on ? 'on' : ''}`}>
      <div className="conn-head">
        {!bare && <img className="conn-icon" src={CONNECTOR_ICON[c.id]} alt="" />}
        <div className="grow">
          <div className="conn-name">
            {!bare && c.name}
            <span className={`conn-state ${state}`}>{state === 'off' ? 'Off' : state === 'ready' ? 'Ready' : 'Needs setup'}</span>
            <span className="pill local">
              <ILock size={10} /> runs on this computer
            </span>
          </div>
          {!bare && <div className="muted small">{c.vendor}</div>}
        </div>
        <label className={`switch ${!c.config.acceptedTerms ? 'locked' : ''}`} title={!c.config.acceptedTerms ? 'Accept the terms below first' : on ? 'Turn off' : 'Turn on'}>
          <input type="checkbox" checked={on} disabled={!c.config.acceptedTerms} onChange={(e) => save({ enabled: e.target.checked })} />
          <span />
        </label>
      </div>

      <p className="conn-tagline">{c.tagline}</p>
      <div className="conn-io">
        <div>
          <span className="io-k">Input</span>
          {c.input}
        </div>
        <div>
          <span className="io-k">Output</span>
          {c.output}
        </div>
        <div>
          <span className="io-k">The AI calls</span>
          <code>{c.callAs}</code>
        </div>
      </div>

      <div className="conn-checks">
        {c.checks.map((k) => (
          <div key={k.label} className="conn-check">
            <span className={`ck ${k.ok ? 'ok' : 'warn'}`}>{k.ok ? <ICheck size={11} /> : '!'}</span>
            <span className="conn-check-label">{k.label}</span>
            <span className="muted small conn-check-detail" title={k.detail}>
              {k.detail}
            </span>
          </div>
        ))}
      </div>

      {c.id === 'medgemma' && (
        <div className="conn-fields">
          <label>
            Local server (OpenAI-compatible)
            <input value={draft.baseUrl ?? ''} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} onBlur={() => draft.baseUrl !== c.config.baseUrl && save({ baseUrl: draft.baseUrl })} />
          </label>
          <label>
            Model name
            <input value={draft.model ?? ''} onChange={(e) => setDraft({ ...draft, model: e.target.value })} onBlur={() => draft.model !== c.config.model && save({ model: draft.model })} />
          </label>
        </div>
      )}
      {c.id === 'scgpt' && (
        <div className="conn-fields">
          <label className="wide">
            Checkpoint folder
            <div className="row tight">
              <input value={draft.modelDir ?? ''} placeholder="e.g. C:\models\scGPT_human" onChange={(e) => setDraft({ ...draft, modelDir: e.target.value })} onBlur={() => draft.modelDir !== c.config.modelDir && save({ modelDir: draft.modelDir })} />
              <button
                className="btn sm"
                onClick={async () => {
                  const f = await api.pickFolder('Choose the scGPT checkpoint folder')
                  if (f) save({ modelDir: f })
                }}
              >
                <IFolder size={13} /> Choose
              </button>
            </div>
          </label>
        </div>
      )}

      <div className="conn-terms">
        <label className="pre-check">
          <input type="checkbox" checked={c.config.acceptedTerms} onChange={(e) => save(e.target.checked ? { acceptedTerms: true } : { acceptedTerms: false, enabled: false })} />
          I have read and accept the {c.name} terms of use.
        </label>
        <div className="muted small">
          {c.licence}{' '}
          <a onClick={() => api.openExternal(c.licenceUrl)}>
            Read the terms <IExternal size={11} />
          </a>{' '}
          ·{' '}
          <a onClick={() => api.openExternal(c.homepage)}>
            Project page <IExternal size={11} />
          </a>
        </div>
      </div>

      {(c.id === 'synapse' || c.id === 'mlds') && (
        <div className="conn-fields">
          <label className="wide">
            {c.name} folder (installed by the app, or your own clone)
            <div className="row tight">
              <input value={draft.repoDir ?? ''} placeholder={c.id === 'mlds' ? 'Install below, or choose a folder that contains synthselector/' : 'Install below, or choose a folder that contains agent/run.py'} onChange={(e) => setDraft({ ...draft, repoDir: e.target.value })} onBlur={() => draft.repoDir !== c.config.repoDir && save({ repoDir: draft.repoDir })} />
              <button
                className="btn sm"
                onClick={async () => {
                  const f = await api.pickFolder(`Choose the ${c.name} folder`)
                  if (f) save({ repoDir: f })
                }}
              >
                <IFolder size={13} /> Choose
              </button>
            </div>
          </label>
        </div>
      )}

      {(c.missingPackages.length > 0 || ((c.id === 'synapse' || c.id === 'mlds') && !c.checks[0].ok)) && (
        <div className="conn-install">
          <span className="muted small">
            {(c.id === 'synapse' || c.id === 'mlds') && !c.checks[0].ok ? (
              <>
                Downloads {c.name} from <b>{c.homepage.replace('https://', '')}</b>
                {c.missingPackages.length ? <> and installs <b>{c.missingPackages.join(', ')}</b></> : null}.
              </>
            ) : (
              <>
                Needs Python packages: <b>{c.missingPackages.join(', ')}</b>.
              </>
            )}{' '}
            Installing restarts the analysis kernel (variables are cleared).
          </span>
          <button className="btn primary sm" disabled={busy !== null} onClick={install}>
            {busy === 'install' ? 'Installing…' : 'Install'}
          </button>
        </div>
      )}
      {log.length > 0 && (
        <pre className="pre-log">
          {log.join('\n')}
          <div ref={logEnd} />
        </pre>
      )}
      {err && (
        <div className="error-text">
          <IClose size={11} /> {err}
        </div>
      )}
    </div>
  )
}

type Category = 'tables' | 'text' | 'omics'

const META: Record<ConnectorId, { short: string; category: Category }> = {
  tabpfn: { short: 'Predict outcomes on small and medium tables, no tuning', category: 'tables' },
  medgemma: { short: 'Turn clinical notes and reports into table columns', category: 'text' },
  scgpt: { short: 'Embed single cells for clustering and annotation', category: 'omics' },
  synapse: { short: 'Synthetic tables with a quality and privacy scorecard', category: 'tables' },
  mlds: { short: 'Rank synthetic datasets and build a balanced training set', category: 'tables' }
}

/** Planned connectors (lumi/Model Connectors.md). Shown so users see the roadmap; not usable yet. */
const PLANNED: { name: string; vendor: string; short: string; category: Category; mark: string }[] = [
  { name: 'AlphaGenome', vendor: 'Google DeepMind', short: 'Variant effect scores added as columns', category: 'omics', mark: 'AG' },
  { name: 'Geneformer', vendor: 'Theodoris lab', short: 'Single-cell embeddings and in silico perturbation', category: 'omics', mark: 'Gf' },
  { name: 'ESM', vendor: 'EvolutionaryScale', short: 'Protein embeddings as features', category: 'omics', mark: 'ES' },
  { name: 'Evo 2', vendor: 'Arc Institute', short: 'DNA embeddings and variant scores', category: 'omics', mark: 'E2' }
]

const TABS: { id: 'all' | Category; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'tables', label: 'Tables' },
  { id: 'text', label: 'Clinical text' },
  { id: 'omics', label: 'Omics' }
]

function Verified(): JSX.Element {
  return (
    <span className="dir-verified" title="Official model from its developer">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2.5l2.4 1.7 2.9-.2 1 2.8 2.4 1.7-.8 2.8.8 2.8-2.4 1.7-1 2.8-2.9-.2L12 21.5l-2.4-1.7-2.9.2-1-2.8L3.3 15.5l.8-2.8-.8-2.8 2.4-1.7 1-2.8 2.9.2z" />
        <path d="M8.5 12l2.4 2.4 4.6-4.8" />
      </svg>
    </span>
  )
}

function StatusBadge({ c }: { c: ConnectorInfo }): JSX.Element | null {
  if (!c.config.enabled) return null
  return <span className={`dir-badge ${c.ready ? 'on' : 'setup'}`}>{c.ready ? 'On' : 'Needs setup'}</span>
}

export function ConnectorsView(): JSX.Element {
  const [list, setList] = useState<ConnectorInfo[] | null>(null)
  const [checking, setChecking] = useState(false)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'all' | Category>('all')
  const [selected, setSelected] = useState<ConnectorId | null>(null)

  const refresh = async (): Promise<void> => {
    setChecking(true)
    try {
      setList(await api.listConnectors())
    } finally {
      setChecking(false)
    }
  }
  useEffect(() => {
    refresh()
  }, [])

  const q = query.trim().toLowerCase()
  const match = (name: string, vendor: string, short: string, cat: Category): boolean =>
    (tab === 'all' || tab === cat) && (!q || `${name} ${vendor} ${short}`.toLowerCase().includes(q))
  const available = (list ?? []).filter((c) => match(c.name, c.vendor, META[c.id].short, META[c.id].category))
  const enabled = available.filter((c) => c.config.enabled)
  const notEnabled = available.filter((c) => !c.config.enabled)
  const planned = PLANNED.filter((p) => match(p.name, p.vendor, p.short, p.category))
  const sel = list?.find((c) => c.id === selected)

  if (sel) {
    return (
      <div className="page dir-page">
        <button className="dir-back" onClick={() => setSelected(null)}>
          <span className="back-chev">
            <IChevron size={12} />
          </span>
          Connectors
        </button>
        <div className="dir-detail-head">
          <img className="dir-detail-icon" src={CONNECTOR_ICON[sel.id]} alt="" />
          <div>
            <h1>
              {sel.name} <Verified />
            </h1>
            <div className="muted">
              Connector · By {sel.vendor} · Runs on this computer
            </div>
          </div>
        </div>
        <ConnectorCard c={sel} onChanged={refresh} bare />
      </div>
    )
  }

  const Row = ({ c }: { c: ConnectorInfo }): JSX.Element => (
    <button className="dir-row" onClick={() => setSelected(c.id)}>
      <img className="dir-icon" src={CONNECTOR_ICON[c.id]} alt="" />
      <span className="dir-text">
        <span className="dir-name">
          {c.name}
          <Verified />
          <StatusBadge c={c} />
        </span>
        <span className="dir-short">{META[c.id].short}</span>
        <span className="dir-meta">
          Connector · By {c.vendor}
        </span>
      </span>
    </button>
  )

  return (
    <div className="page dir-page">
      <div className="dir-top">
        <h1 className="dir-title">Connectors</h1>
        <button className="icon-btn" onClick={refresh} disabled={checking} title="Check again">
          <IRefresh size={15} />
        </button>
      </div>
      <div className="dir-bar">
        <label className="dir-search">
          <ISearch size={15} />
          <input placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
        </label>
        <div className="dir-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={`dir-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <p className="dir-intro">
        Specialist health and biology models the analyst can call as tools. They run on this computer; the AI sees aggregates
        only.
      </p>

      {!list && <div className="muted">Checking connectors…</div>}

      {enabled.length > 0 && (
        <section className="dir-section">
          <div className="dir-section-head">Enabled</div>
          <div className="dir-grid">
            {enabled.map((c) => (
              <Row key={c.id} c={c} />
            ))}
          </div>
        </section>
      )}

      {notEnabled.length > 0 && (
        <section className="dir-section">
          <div className="dir-section-head">Health & biomedical models</div>
          <div className="dir-grid">
            {notEnabled.map((c) => (
              <Row key={c.id} c={c} />
            ))}
          </div>
        </section>
      )}

      {planned.length > 0 && (
        <section className="dir-section">
          <div className="dir-section-head">Coming soon</div>
          <div className="dir-grid">
            {planned.map((p) => (
              <div key={p.name} className="dir-row planned">
                <span className="dir-icon mono">{p.mark}</span>
                <span className="dir-text">
                  <span className="dir-name">
                    {p.name}
                    <span className="soon">soon</span>
                  </span>
                  <span className="dir-short">{p.short}</span>
                  <span className="dir-meta">Connector · By {p.vendor}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {list && !available.length && !planned.length && <div className="muted">No connector matches "{query}".</div>}

      <p className="muted small dir-foot">Each model has its own licence; you are responsible for using it within its terms.</p>
    </div>
  )
}
