/**
 * Privacy statement for NeuroTabs Studio. It describes what the app actually does today;
 * keep it in step with src/main/privacy.ts, orchestrator.ts, audit.ts and sessions.ts.
 */
export const PRIVACY_UPDATED = '11 December 2026'

export function PrivacyStatement(): JSX.Element {
  return (
    <article className="statement">
      <p className="statement-lead">
        NeuroTabs Studio is a private, local-first data analyst for any tabular data, with a speciality in health and biomedical
        data. Your data is read and analysed on your own computer. This statement explains what the app processes, what can leave your computer, and how you stay in
        control.
      </p>
      <p className="muted small">Last updated {PRIVACY_UPDATED} · Applies to NeuroTabs Studio 0.1</p>

      <h3>1. Summary</h3>
      <ul>
        <li>Your tables are opened where they are. They are not uploaded, copied to a server or shared with NeuroTabs.</li>
        <li>All analysis code runs in a Python process on your computer.</li>
        <li>No account is needed, and the app sends no analytics or telemetry.</li>
        <li>
          If you choose a cloud AI model, it receives only column names and types, summary statistics and short, filtered
          summaries of results. It never receives raw rows.
        </li>
        <li>Every request to an AI model is recorded, with its exact content, in an audit log that stays on your computer.</li>
      </ul>

      <h3>2. Data you open</h3>
      <p>
        When you open a CSV, Excel or Parquet file, the app reads it from its location into a local Python process. The file
        itself is not modified, copied elsewhere or uploaded. When you close the app, the Python process and its in-memory
        data end.
      </p>
      <p>
        When you open a folder, the app reads every table inside it in the same way, including subfolders (three levels deep)
        and every sheet of an Excel workbook, up to 60 tables, 200 MB per file and 500 MB in all. Files that are not tables
        (documents, images) are ignored, and files that could not be read are listed on the Data page with the reason. Table
        names come from file and sheet names, so an AI model sees them along with column names: a cloud model sees the names
        of every table in the folder you selected, but never their rows.
      </p>
      <p>
        On loading, the app scans column names and values for possible identifiers (for example names, hospital numbers, phone
        numbers, email addresses, 13-digit national ID numbers and dates). For flagged columns, an AI model receives only the
        column name and type, never any values. The scan helps, but it cannot prove that a table is anonymous.
      </p>

      <h3>3. The AI model and what it receives</h3>
      <p>
        The AI model plans the analysis, writes code and explains results. You choose the model in Models. What it receives
        depends on where it runs:
      </p>
      <table className="plain">
        <tbody>
          <tr>
            <th />
            <th>Local model (Ollama, LM Studio, llama-server)</th>
            <th>Cloud model (Claude Code, API keys)</th>
          </tr>
          <tr>
            <td>Column names, types, missing values</td>
            <td>Yes, on this computer</td>
            <td>Yes</td>
          </tr>
          <tr>
            <td>Summary statistics (counts under 5 shown as "&lt;5")</td>
            <td>Yes, on this computer</td>
            <td>Yes</td>
          </tr>
          <tr>
            <td>Tables from the built-in clinical helpers (for example Table 1)</td>
            <td>Yes, on this computer</td>
            <td>Yes, aggregates only</td>
          </tr>
          <tr>
            <td>Other tables and printed output</td>
            <td>First rows, on this computer</td>
            <td>No: only the table shape; output that may show rows is withheld</td>
          </tr>
          <tr>
            <td>Raw rows, identifier values, figures, files</td>
            <td>No</td>
            <td>No</td>
          </tr>
        </tbody>
      </table>
      <p>
        Cloud providers process what they receive under their own terms and privacy policies, for example Anthropic for Claude
        Code, or OpenAI and others for API keys. Claude Code runs with its tools switched off and in an empty folder, so it
        cannot read your files. In <b>Strict</b> privacy mode, cloud models are blocked and nothing is sent off your computer.
      </p>
      <p>
        These filters are safeguards, not guarantees. Summary statistics from very small cohorts, rare categories or sensitive
        column names (for example <code>HIV_status</code>) can still reveal information. If that is a concern, use a local
        model or Strict mode.
      </p>

      <h3>4. What is stored on your computer</h3>
      <ul>
        <li>
          <b>Analyses (history):</b> your questions, the answers, notebook code and results, including result tables and figures,
          plus the paths of the tables used. Stored in the app's data folder (on Windows,{' '}
          <code>%APPDATA%\NeuroTabs Studio\sessions</code>). Delete any analysis from the sidebar; deletion is permanent.
        </li>
        <li>
          <b>Audit log:</b> every AI request with its exact content, each response, blocked requests, code runs, file loads,
          exports and package installs. Stored in <code>%APPDATA%\NeuroTabs Studio\audit</code>. Open it from Privacy.
        </li>
        <li>
          <b>Settings:</b> preferences and AI model settings. API keys are encrypted with your operating system's credential
          protection and are never written in plain text.
        </li>
        <li>
          <b>Notebook exports</b> contain your code and notes only, never the results or your data.
        </li>
      </ul>

      <h3>5. Network connections</h3>
      <p>The app connects to the network only:</p>
      <ul>
        <li>to the AI model you chose, when you ask a question or press Test;</li>
        <li>to check local AI servers on this computer (ports 11434, 1234 and 8080) when looking for models;</li>
        <li>
          to the Python package index (PyPI), only when you click <b>Proceed to install</b> during setup.
        </li>
      </ul>
      <p>There is no telemetry, advertising, tracking or crash reporting.</p>

      <h3>6. Generated data</h3>
      <p>
        Cohort augmentation and patient simulation with our tabular foundation model are coming soon. When available, they will run on your
        computer, and every generated table will be labelled: "Model-generated. Not a prediction for any real patient. Not
        clinical evidence." Your data will not be used to train shared models.
      </p>

      <h3>7. Your responsibilities</h3>
      <p>
        You remain responsible for having the right to use your data (ethics approval, data-use agreements, consent) and for
        meeting the laws that apply to you, such as Thailand's PDPA, the GDPR or HIPAA. De-identify data before analysis
        where required. NeuroTabs Studio is a research tool; it does not give medical advice and must not be used for clinical
        decisions.
      </p>

      <h3>8. Teams and accounts</h3>
      <p>
        Sign-in and Teams are not available yet. Before they are released, this statement will be updated to describe exactly
        what is shared with a team, and your data will remain on each member's computer.
      </p>

      <h3>9. Changes and contact</h3>
      <p>
        We will update this statement when the app's data handling changes and show the date above. Questions:{' '}
        <a href="https://neurotabs.github.io/" target="_blank" rel="noreferrer">
          neurotabs.github.io
        </a>
        .
      </p>
    </article>
  )
}
