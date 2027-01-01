import { spawn } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { ConnectorConfig, ConnectorId, ConnectorInfo, ConnectorsConfig } from '../shared/types'
import { kernel } from './kernel'
import { installPackages } from './setup'
import { dataDir, loadSettings, updateSettings } from './store'

/**
 * Model connectors (design: Obsidian lumi/Model Connectors.md). A connector is a specialist
 * model the AI analyst calls as a tool from the local kernel. Version 1 ships three, all local:
 * TabPFN (tables), MedGemma (clinical text) and scGPT (single-cell). Synapse and MLDS handle
 * synthetic data: Synapse generates it, MLDS ranks generators and builds a balanced training set.
 */

/** Set to false to take MLDS out of the app again. */
export const MLDS_RELEASED = true
/** Where MLDS is downloaded from. The only place to change when the repository moves. */
const MLDS_REPO = 'neurotabs/MLDS'
const MLDS_URL = `https://github.com/${MLDS_REPO}`

const DEFAULTS: ConnectorsConfig = {
  tabpfn: { enabled: false, acceptedTerms: false },
  medgemma: { enabled: false, acceptedTerms: false, baseUrl: 'http://127.0.0.1:11434/v1', model: 'medgemma' },
  scgpt: { enabled: false, acceptedTerms: false, modelDir: '' },
  synapse: { enabled: false, acceptedTerms: false, repoDir: '' },
  mlds: { enabled: false, acceptedTerms: false, repoDir: '' }
}

const CATALOG: Record<ConnectorId, Omit<ConnectorInfo, 'config' | 'checks' | 'missingPackages' | 'ready'>> = {
  tabpfn: {
    id: 'tabpfn',
    name: 'TabPFN',
    vendor: 'Prior Labs',
    tagline: 'Tabular foundation model: strong predictions on small and medium tables without tuning. A second opinion on your own analysis.',
    input: 'A table with an outcome column',
    output: 'Hold-out performance vs a logistic or linear baseline (aggregates)',
    callAs: 'nt.tabpfn(df, outcome)',
    licence: 'Code Apache 2.0. Model weights (2.5 and later) are gated on Hugging Face under non-commercial licences.',
    licenceUrl: 'https://docs.priorlabs.ai/how-to-access-gated-models',
    homepage: 'https://github.com/PriorLabs/TabPFN'
  },
  medgemma: {
    id: 'medgemma',
    name: 'MedGemma',
    vendor: 'Google Health AI Developer Foundations',
    tagline: 'Medical language model that reads clinical free text (notes, reports) and turns it into new table columns.',
    input: 'A free-text column, plus the fields to extract',
    output: 'New columns in your table; the AI sees only a fill-rate summary',
    callAs: 'nt.medgemma_extract(df, "note", {"smoker": "current, former or never"})',
    licence: 'Health AI Developer Foundations Terms of Use (including its Prohibited Use Policy).',
    licenceUrl: 'https://developers.google.com/health-ai-developer-foundations/terms',
    homepage: 'https://developers.google.com/health-ai-developer-foundations/medgemma'
  },
  scgpt: {
    id: 'scgpt',
    name: 'scGPT',
    vendor: 'Bo Wang lab',
    tagline: 'Single-cell foundation model: embeds cells from an .h5ad file for clustering, annotation and comparison.',
    input: 'A single-cell AnnData file (.h5ad) and a checkpoint (e.g. whole-human)',
    output: 'Cell embeddings in the notebook; the AI sees cell counts per label',
    callAs: 'nt.scgpt_embed("cells.h5ad", label_col="cell_type")',
    licence: 'See the licence in the scGPT repository and the checkpoint terms before use.',
    licenceUrl: 'https://github.com/bowang-lab/scGPT',
    homepage: 'https://github.com/bowang-lab/scGPT'
  },
  synapse: {
    id: 'synapse',
    name: 'Synapse',
    vendor: 'NeuroTabs (mahayasa/synapse)',
    tagline:
      'Synthetic data agent: trains a local CTGAN, TVAE or Gaussian copula on your table, samples synthetic rows, and scores them for fidelity, utility, privacy and leakage.',
    input: 'A table (identifier columns are dropped), optional outcome column',
    output: 'A synthetic table tagged synthetic=True in the notebook; the AI sees only the quality and privacy scorecard',
    callAs: 'nt.synapse_generate(df, rows=1000, algorithm="gaussian_copula", target="outcome")',
    licence: 'MIT License. Research prototype (v0.2): not yet tested on real clinical data. Only the local generators are used here.',
    licenceUrl: 'https://github.com/mahayasa/synapse/blob/main/LICENSE',
    homepage: 'https://github.com/mahayasa/synapse'
  },
  mlds: {
    id: 'mlds',
    name: 'MLDS',
    vendor: `NeuroTabs (${MLDS_REPO})`,
    tagline:
      'Ensemble synthetic data selection: ranks synthetic datasets by how much they help a panel of classifiers on real test rows (F1, AUC, G-Mean), then builds a balanced training set from the best generators with Balanced Union Sampling.',
    input: 'The real table, an outcome column, and two or more synthetic tables with the same columns (for example from Synapse)',
    output: 'A ranking of generators with their gain over real-only training (aggregates); the balanced training set stays in the notebook',
    callAs: 'nt.mlds_select(train, {"CTGAN": syn_ctgan, "TVAE": syn_tvae}, outcome="outcome", test=test, top_k=2)',
    licence: 'Apache License 2.0. Research software: rankings on small test sets are noisy.',
    licenceUrl: `${MLDS_URL}/blob/main/LICENSE`,
    homepage: MLDS_URL
  }
}

export function connectorsConfig(): ConnectorsConfig {
  const saved = loadSettings().connectors ?? ({} as Partial<ConnectorsConfig>)
  return {
    tabpfn: { ...DEFAULTS.tabpfn, ...saved.tabpfn },
    medgemma: { ...DEFAULTS.medgemma, ...saved.medgemma },
    scgpt: { ...DEFAULTS.scgpt, ...saved.scgpt },
    synapse: { ...DEFAULTS.synapse, ...saved.synapse },
    mlds: { ...DEFAULTS.mlds, ...saved.mlds }
  }
}

export function isLoopbackUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return h === 'localhost' || h === '::1' || /^127\./.test(h)
  } catch {
    return false
  }
}

export async function saveConnector(id: ConnectorId, patch: Partial<ConnectorConfig>): Promise<ConnectorsConfig> {
  const all = connectorsConfig()
  const next = { ...all[id], ...patch }
  if (next.baseUrl && !isLoopbackUrl(next.baseUrl)) {
    throw new Error('MedGemma must run on this computer: use a localhost address (for example Ollama on http://127.0.0.1:11434/v1).')
  }
  if (next.enabled && !next.acceptedTerms) throw new Error(`Confirm that you accept the ${CATALOG[id].name} terms first.`)
  all[id] = next
  updateSettings({ connectors: all })
  await kernel.configure(all).catch(() => {})
  return all
}

async function medgemmaModels(baseUrl: string): Promise<string[] | null> {
  if (!isLoopbackUrl(baseUrl)) return null
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 1500)
    const r = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, { signal: ctrl.signal })
    clearTimeout(t)
    if (!r.ok) return null
    const body: any = await r.json()
    return (body?.data ?? []).map((m: any) => String(m.id))
  } catch {
    return null
  }
}

function hfTokenPresent(): boolean {
  return Boolean(process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN) || existsSync(join(homedir(), '.cache', 'huggingface', 'token'))
}

export async function connectorInfo(): Promise<ConnectorInfo[]> {
  const cfg = connectorsConfig()
  let pk: Record<string, boolean> = {}
  try {
    pk = await kernel.connectorStatus()
  } catch {
    /* kernel not running */
  }
  const out: ConnectorInfo[] = []

  // TabPFN
  {
    const checks = [
      { label: 'tabpfn package', ok: Boolean(pk.tabpfn), detail: pk.tabpfn ? 'Installed' : 'Not installed (pulls in PyTorch, about 1–2 GB)' },
      {
        label: 'Model weights access',
        ok: hfTokenPresent(),
        detail: hfTokenPresent()
          ? 'Hugging Face token found. Weights download on first use, then work offline.'
          : 'Accept the licence on Hugging Face and log in (hf auth login) so the weights can download once.'
      }
    ]
    out.push({ ...CATALOG.tabpfn, config: cfg.tabpfn, checks, missingPackages: pk.tabpfn ? [] : ['tabpfn'], ready: checks.every((c) => c.ok) })
  }

  // MedGemma
  {
    const models = await medgemmaModels(cfg.medgemma.baseUrl ?? '')
    const want = (cfg.medgemma.model ?? 'medgemma').toLowerCase()
    const has = models?.some((m) => m.toLowerCase().startsWith(want)) ?? false
    const checks = [
      {
        label: 'Local model server',
        ok: models !== null,
        detail: models !== null ? `Running at ${cfg.medgemma.baseUrl}` : `Not reachable at ${cfg.medgemma.baseUrl}. Start Ollama or LM Studio.`
      },
      {
        label: 'MedGemma model',
        ok: has,
        detail: has ? `"${cfg.medgemma.model}" is available` : `Not found. With Ollama: ollama pull ${cfg.medgemma.model || 'medgemma'}`
      }
    ]
    out.push({ ...CATALOG.medgemma, config: cfg.medgemma, checks, missingPackages: [], ready: checks.every((c) => c.ok) })
  }

  // scGPT
  {
    const dir = cfg.scgpt.modelDir ?? ''
    const ckptOk = Boolean(dir) && ['args.json', 'best_model.pt', 'vocab.json'].every((f) => existsSync(join(dir, f)))
    const missing = [!pk.scgpt && 'scgpt', !pk.scanpy && 'scanpy'].filter(Boolean) as string[]
    const checks = [
      { label: 'scgpt and scanpy packages', ok: missing.length === 0, detail: missing.length ? `Not installed: ${missing.join(', ')}` : 'Installed' },
      { label: 'PyTorch', ok: Boolean(pk.torch), detail: pk.torch ? 'Installed (a GPU makes embedding much faster)' : 'Installed together with scGPT' },
      {
        label: 'Checkpoint folder',
        ok: ckptOk,
        detail: ckptOk ? dir : dir ? 'Folder must contain args.json, best_model.pt and vocab.json' : 'Download a checkpoint (whole-human recommended) and choose its folder'
      }
    ]
    out.push({ ...CATALOG.scgpt, config: cfg.scgpt, checks, missingPackages: missing, ready: checks.every((c) => c.ok) })
  }

  // Synapse
  {
    const dir = cfg.synapse.repoDir ?? ''
    const repoOk = Boolean(dir) && existsSync(join(dir, 'agent', 'run.py')) && existsSync(join(dir, 'agent', 'evaluate.py'))
    const missing = [!pk.sdv && 'sdv', !pk.yaml && 'pyyaml'].filter(Boolean) as string[]
    const checks = [
      {
        label: 'Synapse toolkit',
        ok: repoOk,
        detail: repoOk ? dir : dir ? 'Folder must contain agent/run.py and agent/evaluate.py' : 'Not installed: Install downloads it from GitHub'
      },
      { label: 'sdv and pyyaml packages', ok: missing.length === 0, detail: missing.length ? `Not installed: ${missing.join(', ')}` : 'Installed (CTGAN, TVAE, Gaussian copula)' }
    ]
    out.push({ ...CATALOG.synapse, config: cfg.synapse, checks, missingPackages: missing, ready: checks.every((c) => c.ok) })
  }

  // MLDS
  if (MLDS_RELEASED) {
    const dir = cfg.mlds.repoDir ?? ''
    const folderOk = Boolean(dir) && existsSync(join(dir, 'synthselector', 'balanced_union_sampling.py'))
    const ok = folderOk || Boolean(pk.synthselector)
    const checks = [
      {
        label: 'MLDS toolkit (synthselector)',
        ok,
        detail: folderOk
          ? dir
          : ok
            ? 'Installed as a Python package'
            : dir
              ? 'Folder must contain synthselector/balanced_union_sampling.py'
              : 'Not installed: Install downloads it from GitHub'
      }
    ]
    out.push({ ...CATALOG.mlds, config: cfg.mlds, checks, missingPackages: [], ready: ok })
  }
  return out
}

/** Lines for the AI's system prompt: only connectors that are switched on. */
export function connectorPrompt(): string {
  const cfg = connectorsConfig()
  const on = (Object.keys(CATALOG) as ConnectorId[]).filter((id) => cfg[id].enabled)
  if (!on.length) return ''
  return [
    'Connected specialist models (run on this computer; call them from Python):',
    ...on.map((id) => `  - ${CATALOG[id].callAs}: ${CATALOG[id].name}. ${CATALOG[id].tagline} Returns: ${CATALOG[id].output}.`),
    '  Use a connector when it fits the question, and say which model produced the result.',
    ...(cfg.synapse.enabled
      ? ['  Synapse output is synthetic: report its scorecard, state the generated-data banner, and never pool synthetic rows with real rows as extra sample size.']
      : []),
    ...(MLDS_RELEASED && cfg.mlds.enabled
      ? [
          '  MLDS: split the real rows into train and test first, generate synthetic data from train only, then call nt.mlds_select(train, {...}, outcome=..., test=test). Report the ranking with each generator\'s gain over real-only training; treat small gaps on small test sets as ties; do not recommend a generator that never beats real-only. The balanced set mixes real and synthetic rows: evaluate models on `<name>_test`, never on the balanced set.'
        ]
      : [])
  ].join('\n')
}

/**
 * Install a connector after the user clicks Install: pip packages, and for Synapse a clone of the
 * public repository into the app's data folder. Output is streamed to onLog.
 */
export async function installConnector(id: ConnectorId, onLog: (line: string) => void): Promise<boolean> {
  if (id === 'mlds' && !MLDS_RELEASED) return false
  const info = (await connectorInfo()).find((c) => c.id === id)
  if (!info) return false
  if (id === 'mlds') {
    const cfg = connectorsConfig().mlds
    const marker = ['synthselector', 'balanced_union_sampling.py']
    if (!info.checks[0].ok && !(cfg.repoDir && existsSync(join(cfg.repoDir, ...marker)))) {
      const dest = join(dataDir(), 'connectors', 'mlds')
      if (!existsSync(join(dest, ...marker)) && !(await gitClone(`${MLDS_URL}.git`, dest, onLog))) return false
      const all = connectorsConfig()
      all.mlds = { ...all.mlds, repoDir: dest }
      updateSettings({ connectors: all })
      await kernel.configure(all).catch(() => {})
    }
    return true
  }
  if (id === 'synapse') {
    const cfg = connectorsConfig().synapse
    const have = cfg.repoDir && existsSync(join(cfg.repoDir, 'agent', 'run.py'))
    if (!have) {
      const base = join(dataDir(), 'connectors')
      mkdirSync(base, { recursive: true })
      const dest = join(base, 'synapse')
      if (!existsSync(join(dest, 'agent', 'run.py'))) {
        onLog(`> git clone --depth 1 https://github.com/mahayasa/synapse.git ${dest}`)
        const ok = await new Promise<boolean>((resolve) => {
          const p = spawn('git', ['clone', '--depth', '1', 'https://github.com/mahayasa/synapse.git', dest], { windowsHide: true })
          const pipe = (d: Buffer): void => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => onLog(l))
          p.stdout.on('data', pipe)
          p.stderr.on('data', pipe)
          p.on('error', (e) => {
            onLog(`Could not run git: ${e.message}. Install Git, or download the repository and choose its folder.`)
            resolve(false)
          })
          p.on('close', (code) => resolve(code === 0))
        })
        if (!ok) return false
      }
      const all = connectorsConfig()
      all.synapse = { ...all.synapse, repoDir: dest }
      updateSettings({ connectors: all })
      await kernel.configure(all).catch(() => {})
    }
  }
  if (info.missingPackages.length) return installPackages(info.missingPackages, onLog)
  return true
}

async function gitClone(url: string, dest: string, onLog: (line: string) => void): Promise<boolean> {
  mkdirSync(join(dest, '..'), { recursive: true })
  onLog(`> git clone --depth 1 ${url} ${dest}`)
  return new Promise<boolean>((resolve) => {
    const p = spawn('git', ['clone', '--depth', '1', url, dest], { windowsHide: true })
    const pipe = (d: Buffer): void => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => onLog(l))
    p.stdout.on('data', pipe)
    p.stderr.on('data', pipe)
    p.on('error', (e) => {
      onLog(`Could not run git: ${e.message}. Install Git, or download the repository and choose its folder.`)
      resolve(false)
    })
    p.on('close', (code) => resolve(code === 0))
  })
}
