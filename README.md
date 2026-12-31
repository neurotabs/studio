<p align="center">
  <img src="docs/assets/neurotabs-icon.png" alt="NeuroTabs icon" width="120">
</p>

<h1 align="center">NeuroTabs Studio</h1>

<p align="center">
  <b>Your private AI data workspace</b><br>
  Works with any table, specialised in health and biomedical data with a tabular foundation model.
</p>

<p align="center">
  <img alt="Platform: Windows, macOS, Linux" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-1f5fe0">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-38-1f5fe0">
  <img alt="Python 3.9+" src="https://img.shields.io/badge/Python-3.9%2B-1f5fe0">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-1f5fe0"></a>
  <img alt="Status: research prototype" src="https://img.shields.io/badge/status-research%20prototype-orange">
</p>

<p align="center">
  <img src="docs/assets/screenshot-chat.png" alt="NeuroTabs Studio opening screen: Chat and Agent modes, Analyst, Data, Dashboards" width="860">
</p>

**NeuroTabs Studio is your private AI data workspace.** Find data, ask questions in plain language, build dashboards, or let an agent work on your Excel and CSV files with your approval. Code runs on your computer, and your rows never go to the AI.

> **Status: research prototype (v0.1.0).** Not for clinical decisions. NeuroTabs' tabular foundation model is still in research, so cohort augmentation and patient simulation are shown as *coming soon*.

## Features

- **Chat analysis.** Ask in plain language and get tables, charts and the code behind them.
- **Find datasets.** Search public data and start analysing it. See [Find datasets](#find-datasets).
- **Agents.** AI agents work on your Excel and CSV files; you approve every change. See [Agents](#agents).
- **Data Science mode.** Prediction with leakage checks and honest limits. See [Data Science mode](#data-science-mode).
- **Dashboards.** Build charts and export them. See [Dashboards](#dashboards).
- **Any AI model.** Local (Ollama, LM Studio), cloud (Gemini, OpenAI, DeepSeek and others) or Claude Code.
- **Connectors.** Local specialist models: TabPFN, MedGemma, scGPT, [Synapse](https://github.com/neurotabs/synapse) and [MLDS](https://github.com/neurotabs/MLDS).

## Find datasets

- Search OpenML, UCI, Hugging Face, Zenodo and a hand-picked list, grouped by subject (health, biology, finance and more).
- See columns, licence and size before you download, and choose where the file is saved.
- Start on it with Lamda, the data scientist, in a new or existing project.
- Only your search words are sent to these sites. Strict privacy mode turns the finder off.

Some datasets are link only and need access from their owner. Always check the licence before you use the data.

## Data Science mode

The AI follows fixed steps and shows the code for each: define the outcome, check the data for leakage, compare models against a baseline, explain the result and report it. It says so when a model is not clearly better than the baseline. Results are for research, not clinical decisions.

## Dashboards

- Add charts, number tiles and tables yourself, pin them from a chat, or ask Dash to propose them and approve what you want.
- Export as HTML, PDF or PNG.
- Dashboards keep summaries only, never rows, and hide groups under 5.

## Agents

Switch to **Agent mode** to add formulas, clean columns or make summary tables.

- **Agents:** Dash (data analyst), Tabs (data helper), Lamda (data scientist), Gene (bioinformatics), Sigmoid (research) or your own custom agent.
- **Teams:** up to five agents in a project. Mention up to three with `@` in one message, and a person in charge writes the final answer.
- **You stay in control:** every change is previewed, needs your approval and can be undone.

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
| [MLDS](https://github.com/neurotabs/MLDS) | Ranks synthetic datasets on real test rows and builds a balanced training set from the best | Apache 2.0 |

Each connector is off until you accept its terms and switch it on. Check each model's licence before commercial use.

## Install

### Windows installer

Download `NeuroTabs-Studio-Setup-<version>.exe` from the [Releases page](https://github.com/neurotabs/studio/releases) and run it. The installer is **not code-signed** yet, so Windows SmartScreen may show "Windows protected your PC": choose **More info → Run anyway**.

### Mac and Linux

Download the `.dmg` (Apple chip: `mac-arm64`, Intel: `mac-x64`) or the Linux `.AppImage` from the same [Releases page](https://github.com/neurotabs/studio/releases), and follow the steps there. These builds are new, unsigned and not yet tested on those systems.

You also need **Python 3.9 or newer** ([python.org](https://www.python.org/downloads/)). On first launch the app checks Python and offers to install the analysis packages (pandas, NumPy, Matplotlib, SciPy, scikit-learn; optional openpyxl and PyArrow).

### Set up an AI model

NeuroTabs Studio needs one AI model to plan the analysis. Open **Settings → Providers**, click **+ Connect** next to a provider and follow the dialog. The app checks the connection and, for most providers, lists the models it finds. Then choose which models to show under **Settings → Models**, and pick one from the model button in the chat box.

| Provider | Runs | What to do |
|---|---|---|
| **Ollama** | Locally | Install [Ollama](https://ollama.com/), then download a model, for example `ollama pull llama3.2`. Click **Connect**; the app finds it at `http://127.0.0.1:11434`. |
| **LM Studio** | Locally | Install [LM Studio](https://lmstudio.ai/), download a model, open **Developer** and start the local server. Click **Connect**. |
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
| `src/main/datasetFinder.ts`, `finderCatalog.ts` | Dataset search and download, hand-picked list |
| `python/nt_agent.py` | Agent mode `ag` helpers: staged changes, formula checks, apply with snapshot |
| `src/main/agentRunner.ts`, `agentProjects.ts` | Agent loop with approval, blocked code, saved projects, undo |
| `src/renderer/src/views/Agents.tsx` | Agent panel: picker, setup, workspace, proposals, `@` mentions |
| `python/nt_dash.py` | Dashboard panel maths (counts, means with intervals, bins, heat maps; small groups hidden) |
| `src/shared/dashCharts.ts`, `dashPage.ts` | Dashboard charts and page, drawn the same way in the app and in exports |
| `src/main/dashboards.ts`, `dashExport.ts` | Saved dashboards, Ask AI panels, HTML / PDF / PNG export |
| `python/nt_connectors.py` | Connector functions (`nt.tabpfn`, `nt.medgemma_extract`, `nt.scgpt_embed`, `nt.synapse_generate`) |
| `src/renderer/` | React UI |

## Roadmap

- **Tabular foundation model** (in research): cohort augmentation and patient simulation, with a Validator scorecard.
- **Artifacts**: a place to store and share your generated synthetic data.
- **Database connectors**: analyse tables straight from local databases such as MySQL and PostgreSQL.
- **More connectors** for biomedical data: language, imaging and signals, omics and molecular sequences.
- Teams (sign-in, shared analyses, team privacy policy).
- **Dashboard sharing**: filters, scheduled refresh and share links for teams.
- **NeuroTabs hosted fine-tuned LLM**.
- **Self-hosted MCP server** for NeuroTabs products.
- **Curated synthetic data** made with the NeuroTabs synthetic data generation method.
- **Watermarked synthetic data**, and a learned watermark model.

## Disclaimer

NeuroTabs Studio is research software. It does not give medical advice, and its results must not be used for clinical decisions. You are responsible for having the right to use your data (ethics approval, data-use agreements, consent) and for meeting the laws that apply to you, such as the GDPR or HIPAA. Generated data is labelled "Model-generated. Not a prediction for any real patient. Not clinical evidence."

## License

[MIT](LICENSE) © 2026 NeuroTabs.

This licence covers NeuroTabs Studio's own code. The models and tools you connect (AI providers, TabPFN, MedGemma, scGPT, Synapse) keep their own licences and terms; check them before use.
