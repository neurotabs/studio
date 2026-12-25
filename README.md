<p align="center">
  <img src="docs/assets/neurotabs-icon.png" alt="NeuroTabs icon" width="120">
</p>

<h1 align="center">NeuroTabs Studio</h1>

<p align="center">
  <b>Private, local-first AI data analyst</b><br>
  Works with any table, specialised in health and biomedical data with the Lumi model.
</p>

<p align="center">
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows-1f5fe0">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-38-1f5fe0">
  <img alt="Python 3.9+" src="https://img.shields.io/badge/Python-3.9%2B-1f5fe0">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-1f5fe0"></a>
  <img alt="Status: research prototype" src="https://img.shields.io/badge/status-research%20prototype-orange">
</p>

<p align="center">
  <img src="docs/assets/screenshot-chat.png" alt="NeuroTabs Studio opening screen: Chat and Agent modes, Analyst, Data, Dashboards" width="860">
</p>

Ask questions about your data the way you would ask a colleague. An AI model works out the analysis and writes the Python, your computer runs it, and every answer comes with the code behind it, so you can check the work. Switch to **Agent** mode and an AI agent does hands-on work in your Excel and CSV files instead: it adds formulas, cleans a column or builds a summary table, and shows each change for you to approve before anything is saved. Either way, your rows never go to the AI. It sees only column names, summary statistics and filtered results.

> **Status: research prototype (v0.1.0).** Not for clinical decisions. Lumi, NeuroTabs' tabular foundation model, is still in research, so cohort augmentation and patient simulation are shown as *coming soon*.

## Features

- **Chat-first analysis.** Answers stream in; each analysis step appears as a card with its tables and charts, and the full code is one click away. A notebook drawer lets you edit and re-run any cell, and export to `.ipynb` (code only).
- **Data Science mode.** Turn it on with the *Data science* toggle in the chat box for prediction and other machine learning, done carefully. See [Data Science mode](#data-science-mode).
- **Dashboards.** Build your own dashboard from your tables, with animated charts you can hover, then export it as HTML, PDF or PNG. See [Dashboards](#dashboards).
- **Agents.** Switch the **Chat | Agent** toggle (top of the sidebar, or Ctrl+Shift+A) to work with an AI agent on your Excel and CSV files, in a panel of its own. The agent shows every step and proposes each change for you to approve. See [Agents](#agents).
- **Built-in clinical helpers.** `nt.table1`, `nt.missing_report`, `nt.plausibility` and `nt.predict` give Table 1, missing-data patterns, clinical range checks, and models with AUROC, 95% CIs and calibration. Counts under 5 are shown as "<5".
- **Any AI model.** Connect a local model (Ollama, LM Studio, llama.cpp), a cloud model (Gemini, DeepSeek, OpenAI, Groq, OpenRouter, any OpenAI-compatible endpoint) or the Claude Code CLI. Switch models from the chat box, which always shows the model in use and whether it runs on this computer or in the cloud.
- **Open a table or a whole folder.** A folder opens every table inside it (CSV, TSV, Excel with every sheet, Parquet), subfolders included. The AI works with the selected table or folder only, and can find how the tables link.
- **Connectors.** Specialist models the analyst can call, all running locally: TabPFN (tabular prediction), MedGemma (clinical notes to columns), scGPT (single-cell embeddings) and [Synapse](https://github.com/neurotabs/synapse) (synthetic tables with a quality and privacy scorecard).
- **Charts you can use.** Zoom, pan, copy and export any chart as PNG.
- **History.** Analyses are saved locally, with search, rename and pin.
- **Startup check.** On launch the app checks Python, the analysis packages, the AI model and the computer, and installs missing packages only after you click *Proceed to install*.
- **Light and dark appearance.**

## Data Science mode

For a deeper dive than a quick question. The AI follows a fixed recipe, one stage at a time, and shows the code for each:

1. **Define** the outcome and the columns that must not be used (identifiers, anything recorded after the outcome).
2. **Check** the data: sample size, class balance, identifier columns, missing data and a scan for columns that give the outcome away (`nt.ds_check`).
3. **Compare** a baseline with logistic or ridge regression, random forest and gradient boosting (`nt.ds_compare`). The data is split first, preprocessing is fitted on the training rows only, rows of the same person stay together when you name a person column, the best model is chosen by cross-validation, and the test set is scored once with a 95% confidence interval. Classification and regression are supported.
4. **Explain** which columns the model relies on and where it works less well (`nt.ds_explain`, `nt.ds_subgroups`). Groups of similar rows come from `nt.ds_cluster`.
5. **Report** the data, split, model, result, limits and package versions (`nt.ds_report`).

If the best model is not clearly better than the baseline, or the sample or number of events is small, the AI says so and does not recommend the model. Importance shows what a model uses, not what causes the outcome. Per-row predictions are never shown to the AI, and counts under 5 are shown as "<5". Results are for research, not clinical decisions.

Example prompts: *"Is this table ready for a model to predict readmit_30d?"*, *"Predict readmit_30d and tell me honestly if the best model can be trusted."*, *"Find groups of similar patients. Are they real or just noise?"*. The mode asks a lot of the AI, so it works best with a capable model.

## Dashboards

A page of charts and numbers you arrange yourself, then export. Open **Dashboards** in the sidebar.

- **Build it your way.** Add number tiles (with a 95% interval), bars, horizontal bars, line, area, donut, histogram, heat map, summary tables and text notes. The panel builder shows a live preview. *Start from a table* makes a first dashboard in one click, and **Ask AI** proposes panels from your request.
- **Pin from an analysis.** Any figure or table in a chat has a *Pin* button that adds it to a dashboard.
- **Arrange and style.** Drag panels to reorder, drag the corner to resize, pick dark or light (new dashboards follow the app theme) and one of five colour palettes. *Refresh* recomputes panels from the open tables, and a saved dashboard reopens even when its table is closed.
- **Export.** Save as one self-contained HTML file (hover tooltips, no network access), a one-page PDF, or a PNG. Before saving, a preview lists everything the file will contain.
- **Privacy.** A dashboard keeps only summaries, never rows. There is no scatter plot or row listing, groups, bins and cells under 5 rows are hidden, and columns that look like identifiers are not offered. *Ask AI* sees column names and summary statistics only, uses the model you selected, and follows Strict mode. Pinned figures and tables must be confirmed before export, and every export is written to the audit log.

## Agents

Chat answers questions. **Agent mode** does work on your files: it adds formula columns, cleans a column, writes a total, or makes a summary table, and you approve every change before it is saved. Switch with the **Chat | Agent** toggle at the top of the sidebar (or **Ctrl+Shift+A**). Agent mode is a separate panel with its own list of projects, so it never gets mixed up with your analyses.

**Projects and agents**
- A **project** is a set of Excel or CSV files (you choose the sheets) and one or more agents. Files are read in place on your computer.
- Pick an agent from a closed set of lab-style roles: **Data Analyst** (Dasha), **Data Helper** (Tabs), **Data Scientist** (Dr. Mochi), **Bioinformatics Assistant** (Gene), **Research Assistant** (Prof. Pip) or a **Custom** agent you describe yourself (a job description and your own rules). Every agent is shown with a cartoon avatar that reacts while it thinks and works, and is always labelled *AI agent*.
- Give an agent your own **name**, **colour** and **voice** (short and plain, friendly, or formal). The name is cosmetic and is not sent to the AI.
- **Add more agents to one project** (up to five) with the **+** in the header. Each keeps its own conversation and they share the project's files. Call one by name with **@**: type `@` in the message box, pick an agent, and write the request (`@Tabs fix the dates in column C`).
- The gear button opens project settings (rename or delete the project). Click an agent to change its settings.

**How a change happens**
1. You ask. The agent reads the table summaries (never raw rows) and writes a small step of Python, shown in a step card.
2. The agent's code cannot write files. It can only **stage** a change with the `ag` helpers (`ag.add_column`, `ag.set_cell`, `ag.update_column`, `ag.save_table`). Code that writes files, deletes, or uses the network is refused.
3. You see a **proposal card** with a before and after preview. Formulas are written as real Excel formulas and **recomputed and compared with pandas**; a formula that does not match is refused before you see it.
4. You press **Approve** or **Reject**. Before an approved change to a file you attached, a **snapshot** is taken, and **Undo** puts the file back (a new file made by the agent is simply removed).
5. Workbooks with charts, pictures, pivot tables, macros or external links, and CSV files that would need formulas, are never rewritten: the result is saved as a **copy** and your original stays untouched.

**How much it asks first.** Choose per agent: *Ask before every change*, *Ask only for my files* (new files are made freely, changes to your attached files still need approval), or *Plan first* (the agent proposes a plan and waits for your go-ahead before it works).

**Limits.** New formulas show their values after the file is opened in Excel (the file library cannot calculate them). `.xls` and Parquet files are saved as an Excel copy. Agents ask a lot of a model, so a capable model works best; small local models may stage a wrong change, which is why nothing is written without you. Agents give no clinical advice and are not for clinical decisions.

**Privacy.** The same rules as chat: raw rows never go to the AI, cloud models get the schema and aggregates only, Strict mode blocks cloud models, counts under 5 are shown as "<5", and every approved change is written to the local audit log.

## Privacy

| | Local model | Cloud model |
|---|---|---|
| Column names, types, missing values | yes | yes |
| Summary statistics (counts under 5 shown as "<5") | yes | yes |
| Tables from the built-in helpers (e.g. Table 1) | yes | yes, aggregates only |
| Other tables and printed output | first rows, on this computer | shape only; output that may show rows is withheld |
| Raw rows, identifier values, figures, files | no | no |

- **Strict mode** allows local models only; cloud models are never contacted. **Standard mode** allows cloud models with the minimal view above.
- Every request to an AI model is written, with its exact content, to a local audit log. Each answer has a receipt showing what was sent and what stayed on the computer.
- API keys are encrypted with the operating system's credential protection. There is no telemetry.
- These are safeguards, not guarantees: aggregates from small cohorts can still reveal information. The full privacy statement is in the app (Settings → Privacy statement).

## Connectors

| Connector | What it does | Licence / terms |
|---|---|---|
| TabPFN (Prior Labs) | Predicts an outcome and compares with a logistic or linear baseline | Code Apache 2.0; weights 2.5+ gated on Hugging Face, non-commercial |
| MedGemma (Google HAI-DEF) | Reads a free-text column and adds structured columns; local server only | Health AI Developer Foundations Terms of Use |
| scGPT (Bo Wang lab) | Embeds single cells from an `.h5ad` file | See the scGPT repository |
| Synapse | Trains a local CTGAN, TVAE or Gaussian copula, samples synthetic rows, scores fidelity, utility, privacy and leakage | MIT |

MLDS (ranking synthetic data generators) is coming soon, after its paper is published. Each connector is off until you accept its terms and switch it on. Check each model's licence before commercial use.

## Install

### Windows installer

Download `NeuroTabs-Studio-Setup-<version>.exe` from the [Releases page](https://github.com/neurotabs/studio/releases) and run it. The installer is **not code-signed** yet, so Windows SmartScreen may show "Windows protected your PC": choose **More info → Run anyway**.

You also need **Python 3.9 or newer** ([python.org](https://www.python.org/downloads/)). On first launch the app checks Python and offers to install the analysis packages (pandas, NumPy, Matplotlib, SciPy, scikit-learn; optional openpyxl and PyArrow).

### Set up an AI model

NeuroTabs Studio needs one AI model to plan the analysis. Open **Settings → Providers**, click **+ Connect** next to a provider and follow the dialog. The app checks the connection and, for most providers, lists the models it finds. Then choose which models to show under **Settings → Models**, and pick one from the model button in the chat box.

| Provider | Runs | What to do |
|---|---|---|
| **Ollama** | On this computer | Install [Ollama](https://ollama.com/), then download a model, for example `ollama pull llama3.2`. Click **Connect**; the app finds it at `http://127.0.0.1:11434`. |
| **LM Studio** | On this computer | Install [LM Studio](https://lmstudio.ai/), download a model, open **Developer** and start the local server. Click **Connect**. |
| **llama.cpp server** | On this computer | Start `llama-server -m your-model.gguf`, then click **Connect**. |
| **Claude Code** | Cloud | Install [Claude Code](https://claude.com/claude-code) and run `claude auth login` once. Click **Connect**; no API key is needed. |
| **Gemini** | Cloud, free tier | Create a free key at [aistudio.google.com](https://aistudio.google.com/) (see below), paste it in **Connect**. |
| **DeepSeek, OpenAI, Groq, OpenRouter** | Cloud | Create an API key on the provider's site, paste it in **Connect**. |
| **Custom endpoint** | Where you point it | Any OpenAI-compatible server: enter its base URL and, if it needs one, an API key. |

If a provider is not running or not installed, the dialog says so, shows the command to run, and has a **Check again** button. API keys are encrypted by the operating system and never stored in plain text.

**Choosing a model.** Models on your computer keep everything local. A small local model has a small context window and may struggle with very wide tables or folders with many tables; a larger model or a cloud model copes better. Models that Ollama serves from the cloud (names ending in `:cloud`) count as cloud models, and Strict privacy mode blocks them.

### Free starter AI model: Gemini

No paid AI plan and no local model? Use Google AI Studio's free Gemini tier (no credit card):

| Model | Use it for |
|---|---|
| **`gemini-3.1-flash-lite`** | Daily tasks: profiling a table, Table 1, quick questions and charts. Fast and light on the free limits. |
| **`gemini-3.5-flash-lite`** | Daily tasks when you want a bit more quality than 3.1 Flash-Lite, still light on the free limits. |
| **`gemini-3.6-flash`** | Heavier tasks: prediction models, multi-step analyses and wide tables. Stronger at writing analysis code. |

All three have a 1M-token context.

1. Create a free API key at [aistudio.google.com](https://aistudio.google.com/) (**Get API key → Create API key**).
2. In NeuroTabs Studio open **Settings → Providers**, click **+ Connect** next to **Google Gemini**, paste the key and click **Connect**. The app checks the key with Google and shows the models; the three above are switched on.
3. Pick one from the model button in the chat box. Use `gemini-3.6-flash` for a heavier analysis, then switch back for everyday work.

Gemini is a cloud model: it receives column names, table names, summary statistics and filtered results, never raw rows, and Strict privacy mode blocks it. Free-tier prompts may be used by Google to improve its products, and free rate limits are shown in AI Studio. For fully private use, choose a local model instead.

### From source

Requirements: Node.js 20+, Python 3.9+.

```powershell
git clone https://github.com/neurotabs/studio.git
cd studio
npm install
npm run dev       # development, with hot reload
npm start         # build and run
```

Build the Windows installer (`dist/NeuroTabs-Studio-Setup-<version>.exe`):

```powershell
npm run dist
```

## How it works

1. You ask a question. The AI gets the schema and summary statistics, filtered by the privacy rules.
2. It replies with a short plan and at most one Python block.
3. The local kernel runs the code. Tables and charts are shown to you; a filtered summary goes back to the AI.
4. This repeats for up to six steps, then the AI answers in plain language, with the key numbers.

| Path | Role |
|---|---|
| `src/main/orchestrator.ts` | Agent loop and system prompt |
| `src/main/privacy.ts` | What the AI may see: schema, aggregates, small-cell suppression, identifier scrubbing |
| `src/main/providers/` | Model detection and clients (OpenAI-compatible, Claude Code) |
| `src/main/connectors.ts` | Connector catalogue, status checks and installs |
| `src/main/setup.ts` | Startup device check and package installer |
| `src/main/audit.ts`, `sessions.ts`, `store.ts` | Audit log, saved analyses, settings and encrypted keys |
| `python/kernel.py` | Persistent Python kernel: runs code, captures tables and charts, profiles data |
| `python/nt_health.py` | Clinical helpers (`nt.table1`, `nt.missing_report`, `nt.plausibility`, `nt.predict`) |
| `python/nt_ds.py` | Data Science mode helpers (`nt.ds_check`, `nt.ds_compare`, `nt.ds_explain`, `nt.ds_subgroups`, `nt.ds_cluster`, `nt.ds_report`) |
| `python/nt_agent.py` | Agent mode `ag` helpers: staged changes, formula checks, apply with snapshot |
| `src/main/agentRunner.ts`, `agentProjects.ts` | Agent loop with approval, blocked code, saved projects, undo |
| `src/renderer/src/views/Agents.tsx` | Agent panel: picker, setup, workspace, proposals, `@` mentions |
| `python/nt_dash.py` | Dashboard panel maths (counts, means with intervals, bins, heat maps; small groups hidden) |
| `src/shared/dashCharts.ts`, `dashPage.ts` | Dashboard charts and page, drawn the same way in the app and in exports |
| `src/main/dashboards.ts`, `dashExport.ts` | Saved dashboards, Ask AI panels, HTML / PDF / PNG export |
| `python/nt_connectors.py` | Connector functions (`nt.tabpfn`, `nt.medgemma_extract`, `nt.scgpt_embed`, `nt.synapse_generate`) |
| `src/renderer/` | React UI |

## Roadmap

- **Lumi** (in research): cohort augmentation and patient simulation, with a Validator scorecard.
- **Artifacts**: a place to store and share your generated synthetic data.
- macOS and Linux installers.
- **Database connectors**: analyse tables straight from local databases such as MySQL and PostgreSQL.
- **More connectors** for biomedical data: language, imaging and signals, omics and molecular sequences.
- Teams (sign-in, shared analyses, team privacy policy).
- **Dashboard sharing**: filters, scheduled refresh and share links for teams.
- **Agent Builder**: describe an agent in your own words, share agent setups with a team, add model tools (prediction, missing-value filling) and run agents on a schedule. A first version of Agents (ready-made roles, approvals, undo) is already in the app.
- **NeuroTabs hosted fine-tuned LLM**.
- **Self-hosted MCP server** for NeuroTabs products.
- **Curated synthetic data** made with the NeuroTabs synthetic data generation method.
- **Watermarked synthetic data**, and a learned watermark model.

## Disclaimer

NeuroTabs Studio is research software. It does not give medical advice, and its results must not be used for clinical decisions. You are responsible for having the right to use your data (ethics approval, data-use agreements, consent) and for meeting the laws that apply to you, such as the GDPR or HIPAA. Generated data is labelled "Model-generated. Not a prediction for any real patient. Not clinical evidence."

## License

[MIT](LICENSE) © 2026 NeuroTabs.

This licence covers NeuroTabs Studio's own code. The models and tools you connect (AI providers, TabPFN, MedGemma, scGPT, Synapse) keep their own licences and terms; check them before use.
