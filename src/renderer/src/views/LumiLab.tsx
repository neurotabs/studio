import { useState } from 'react'
import { GENERATED_BANNER, type DatasetProfile } from '@shared/types'

type Tab = 'playground' | 'card' | 'api'
const TABS: [Tab, string][] = [
  ['playground', 'Playground'],
  ['card', 'Model card'],
  ['api', 'API']
]

const TOOLS = {
  augment: {
    name: 'Cohort augmentation',
    about: 'More rows like your cohort, a larger rare subgroup, or filled missing values.',
    chips: ['More like the cohort', 'Boost a rare subgroup', 'Fill missing values']
  },
  simulate: {
    name: 'Patient simulation',
    about: 'A virtual cohort with the traits you choose, for experiments and stress tests.',
    chips: ['Explore a virtual cohort', 'Stress-test a model', 'What-if (research)']
  }
}

const CHECKS = [
  ['Utility', 'Does training with the new rows help on real test rows?'],
  ['Fidelity', 'Do distributions, correlations and rare subgroups match?'],
  ['Privacy', 'Are any rows copies of, or too close to, real ones?'],
  ['Plausibility', 'Do values pass range and rule checks?']
]

/** A table of placeholder bars: shows the shape of a result without inventing any data. */
function Ghost({ cols, rows, added }: { cols: string[]; rows: number; added?: boolean }): JSX.Element {
  return (
    <div className="lab-table" aria-hidden="true">
      <div className="lab-tr head">
        {cols.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={`lab-tr ${added && r >= rows - 3 ? 'new' : ''}`}>
          {cols.map((c, i) => (
            <span key={c}>
              <i style={{ width: `${38 + ((r * 23 + i * 31) % 48)}%`, animationDelay: `${(r + i) * 0.12}s` }} />
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

/** NeuroTabs Lab: a preview of the generation tools. The tabular foundation model is still in research. */
export function LumiLab({ datasets }: { datasets: DatasetProfile[] }): JSX.Element {
  const [tab, setTab] = useState<Tab>('playground')
  const [tool, setTool] = useState<keyof typeof TOOLS>('augment')
  const own = datasets[0]?.columns.slice(0, 4).map((c) => c.name)
  const cols = own?.length ? own : ['column A', 'column B', 'column C', 'column D']
  const t = TOOLS[tool]

  return (
    <div className="page lab">
      <header className="lab-head">
        <h1>
          neurotabs/<b>Tabular Foundation Model</b>
        </h1>
        <nav className="lab-tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
      </header>

      <div className="lab-notice">
        <i />
        Coming soon. The model is in research, so nothing here can be run yet.
      </div>

      <div className="lab-layout">
        <section className="lab-main" key={tab}>
          {tab === 'playground' && (
            <>
              <div className="lab-switch">
                {(Object.keys(TOOLS) as (keyof typeof TOOLS)[]).map((k) => (
                  <button key={k} className={tool === k ? 'on' : ''} onClick={() => setTool(k)}>
                    {TOOLS[k].name}
                  </button>
                ))}
              </div>
              <div className="lab-stage">
                <div className="lab-veil">
                  <Ghost cols={cols} rows={9} added />
                </div>
                <div className="lab-soon">
                  <div className="lab-orb" />
                  <h2>{t.name}</h2>
                  <p>{t.about}</p>
                  <div className="lab-chips">
                    {t.chips.map((c) => (
                      <span key={c}>{c}</span>
                    ))}
                  </div>
                  <span className="lab-pill">Coming soon</span>
                </div>
              </div>
              <p className="muted small">{GENERATED_BANNER}</p>
            </>
          )}

          {tab === 'card' && (
            <>
              <div className="lab-panel">
                <h2>What it is</h2>
                <p>
                  NeuroTabs' own tabular foundation model for biomedical data. It is being built around how health data behaves:
                  skewed lab values, bounded vital signs, values that are missing for a reason, and rare outcomes.
                </p>
                <h2>Limits it will keep</h2>
                <ul>
                  <li>Generated rows are marked as synthetic and never count as extra real sample size.</li>
                  <li>A virtual cohort is not a copy of any real patient.</li>
                  <li>No claim about what will happen to a particular patient.</li>
                </ul>
              </div>
              <div className="lab-checks">
                {CHECKS.map(([name, question]) => (
                  <div key={name}>
                    <span>{name}</span>
                    <em>planned</em>
                    <p>{question}</p>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'api' && (
            <div className="lab-code">
              <div className="lab-code-head">
                <span>Python</span>
                <em>Sketch only, names may change</em>
              </div>
              <pre>
                {`# Not available yet
synthetic = nt.generate(
    cohort,            # your table
    rows=500,
    goal="rare_subgroup",
    seed=42,
)
nt.validate(synthetic, cohort)   # utility, fidelity, privacy, plausibility`}
              </pre>
            </div>
          )}
        </section>

        <aside className="lab-side">
          <h3>About</h3>
          <p>Generates and checks tabular data for health and biomedical research.</p>
          <div className="lab-chips">
            <span>Tabular</span>
            <span>Biomedical</span>
            <span>Synthetic data</span>
          </div>
          <dl>
            <dt>Status</dt>
            <dd>
              <i className="lab-dot" /> In research
            </dd>
            <dt>Runs on</dt>
            <dd>This computer (planned)</dd>
            <dt>Your rows</dt>
            <dd>Stay local</dd>
            <dt>Available</dt>
            <dd>Not yet</dd>
          </dl>
        </aside>
      </div>
    </div>
  )
}
