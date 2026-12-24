import { GENERATED_BANNER, type DatasetProfile } from '@shared/types'

/**
 * NeuroTabs Lab: the two generation tools from the product design. Both are "coming soon":
 * the Lumi tabular model is still at the research stage, so the controls are shown but
 * disabled. The LLM never generates patient rows; only Lumi will.
 */
export function LumiLab({ datasets }: { datasets: DatasetProfile[] }): JSX.Element {
  const cols = datasets[0]?.columns ?? []
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>
            NeuroTabs Lab <span className="soon big">coming soon</span>
          </h1>
          <p className="muted">
            Lumi is NeuroTabs' own tabular foundation model for biomedical data, built with a biomedical prior (log-normal labs,
            bounded vitals, informative missingness, rare positives). It is in the research stage. When it is ready, these tools
            run fully on this computer.
          </p>
        </div>
      </div>

      <div className="banner-generated">{GENERATED_BANNER}</div>

      <div className="lumi-grid">
        <div className="lumi-card">
          <div className="lumi-card-head">
            <div>
              <div className="lumi-title">Cohort Augmentation</div>
              <div className="muted small">More patients like the cohort, a boosted rare subgroup, or filled missing values</div>
            </div>
            <span className="soon">soon</span>
          </div>
          <fieldset disabled className="lumi-form">
            <label>
              Dataset
              <select>
                {datasets.length ? datasets.map((d) => <option key={d.name}>{d.name}</option>) : <option>No dataset loaded</option>}
              </select>
            </label>
            <label>
              Goal
              <select>
                <option>More patients like the cohort</option>
                <option>Boost a rare subgroup</option>
                <option>Fill missing values</option>
              </select>
            </label>
            <div className="two">
              <label>
                Rows to generate
                <input type="number" defaultValue={500} />
              </label>
              <label>
                Seed
                <input type="number" defaultValue={42} />
              </label>
            </div>
            <label>
              Target subgroup
              <input placeholder="e.g. readmit_30d == 1 and sex == 'F'" />
            </label>
            <label>
              Columns to keep unchanged
              <select multiple size={3}>
                {cols.map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
              </select>
            </label>
            <button className="primary">Generate with Lumi</button>
          </fieldset>
          <ul className="rules">
            <li>Fit on the training pool only; the test set is never seen.</li>
            <li>
              Output rows are tagged <code>synthetic=true</code>, merged or kept separate.
            </li>
            <li>Synthetic rows never count as extra real sample size; no narrower confidence intervals.</li>
            <li>The Validator scorecard runs before any export.</li>
          </ul>
        </div>

        <div className="lumi-card">
          <div className="lumi-card-head">
            <div>
              <div className="lumi-title">Patient Simulation</div>
              <div className="muted small">Virtual cohort conditioned on chosen traits, for in silico experiments and stress tests</div>
            </div>
            <span className="soon">soon</span>
          </div>
          <fieldset disabled className="lumi-form">
            <label>
              Condition on
              <input placeholder="female, age 60–70, HbA1c > 8" />
            </label>
            <div className="two">
              <label>
                Virtual patients
                <input type="number" defaultValue={200} />
              </label>
              <label>
                Seed
                <input type="number" defaultValue={42} />
              </label>
            </div>
            <label>
              Experiment
              <select>
                <option>Explore the virtual cohort</option>
                <option>Stress-test a model</option>
                <option>What-if on a stated causal model (research)</option>
              </select>
            </label>
            <button className="primary">Simulate with Lumi</button>
          </fieldset>
          <ul className="rules">
            <li>A virtual cohort, not a twin of any real patient.</li>
            <li>No claim about what happens to a specific patient or under a changed treatment.</li>
            <li>"What if" only on columns with a stated causal model, shown as a hypothesis with its assumptions.</li>
          </ul>
        </div>

        <div className="lumi-card wide">
          <div className="lumi-title">Validator scorecard (planned, ships with generation)</div>
          <div className="score-grid">
            {[
              ['Utility', 'Train on synthetic, test on real vs real only vs real + augmented'],
              ['Fidelity', 'Per-column distributions, correlation differences, rare-subgroup coverage'],
              ['Privacy', 'Nearest-neighbour distance, exact copies, membership inference'],
              ['Plausibility', 'Range and rule checks, e.g. diastolic below systolic']
            ].map(([t, d]) => (
              <div key={t} className="score">
                <div className="score-head">
                  <span>{t}</span>
                  <span className="pill">pending</span>
                </div>
                <div className="muted small">{d}</div>
              </div>
            ))}
          </div>
          <p className="muted small">
            Every run will log data source, model version, seed and settings, and exports will carry a data card saying how the
            data was made and what it may and may not be used for.
          </p>
        </div>
      </div>
    </div>
  )
}
