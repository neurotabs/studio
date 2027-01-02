import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, nativeTheme, shell } from 'electron'
import { randomUUID } from 'crypto'
import { writeFileSync } from 'fs'
import { join } from 'path'
import { effectiveLocality } from '../shared/catalog'
import type { AgentEvent, AgentScope, Cell, ConnectorConfig, ConnectorId, ConnectRequest, Dashboard, DashFormat, PanelSpec, PanelType, ProbeRequest, ProviderConfig, Session, Settings } from '../shared/types'
import { audit, auditFolder, readAudit } from './audit'
import { kernel } from './kernel'
import { cancelRun, runAgent } from './orchestrator'
import { cancelProject, decideProposal, runProject, type GoalRun } from './agentRunner'
import { bookmarks, cancelDownload, chosenFolder, datasetDetails, downloadDataset, parquetReady, searchDatasets, setBookmark, setFolder } from './datasetFinder'
import type { FinderResult } from '../shared/finder'
import { deleteSavedAgent, libraryUsage, listLibrary, saveToLibrary } from './agentLibrary'
import { attachFiles, attachFolder, scanFolder, deleteProject, getProject, listProjects, prepareProject, saveProject, searchProjects, sheetsOf, undoProposal } from './agentProjects'
import { agentById, MAIN_AGENT, type SavedAgent, type AgentProject, type ProjectEvent, type Proposal } from '../shared/agents'
import { connectorInfo, installConnector, saveConnector } from './connectors'
import { checkDevice, installPackages } from './setup'
import { computePanel, deleteDashboard, getDashboard, listDashboards, refreshDashboard, saveDashboard, suggestPanels } from './dashboards'
import { renderDashboard } from './dashExport'
import { dashboardHtml } from '../shared/dashPage'
import { deleteSession, getSession, listSessions, patchSession, saveSession, searchSessions } from './sessions'
import { testProvider } from './providers/clients'
import { detectProviders, envKeyFor, listModels } from './providers/detect'
import { autoDetectModels, connect, probe, refreshModels, selectModel, setAllModels, setModelEnabled, updateKey } from './providers/manage'
import { getKey, hasKey, loadSettings, saveSettings, setKey, updateSettings } from './store'

let win: BrowserWindow | null = null

const resourceBase = (): string => (app.isPackaged ? process.resourcesPath : app.getAppPath())

/** Apply the appearance setting to native UI (title-bar buttons, dialogs, prefers-color-scheme). */
function applyTheme(): void {
  nativeTheme.themeSource = loadSettings().theme ?? 'dark'
  const dark = nativeTheme.shouldUseDarkColors
  try {
    win?.setTitleBarOverlay({ color: dark ? '#121212' : '#fafafa', symbolColor: dark ? '#a3a3a3' : '#52525b', height: 38 })
  } catch {
    /* not supported on this platform */
  }
  win?.setBackgroundColor(dark ? '#121212' : '#fafafa')
}
nativeTheme.on('updated', applyTheme)

// An app opened from the Mac Dock does not get the terminal's PATH, so Python, Ollama and Claude Code
// would not be found. Add the usual install places.
if (process.platform !== 'win32') {
  const usual = ['/opt/homebrew/bin', '/usr/local/bin']
  const path = (process.env.PATH ?? '').split(':')
  const extra = [...usual, `${process.env.HOME}/.local/bin`].filter((d) => !path.includes(d))
  process.env.PATH = (process.platform === 'darwin' ? [...extra, ...path] : [...path, ...extra]).join(':')
}

// A stray error in one feature must not take the whole app down: log it and carry on.
process.on('uncaughtException', (e) => console.error('uncaughtException', e))
process.on('unhandledRejection', (e) => console.error('unhandledRejection', e))

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: 'NeuroTabs Studio',
    icon: join(resourceBase(), 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    backgroundColor: '#121212',
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#121212', symbolColor: '#a3a3a3', height: 38 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.setMenuBarVisibility(false)
  applyTheme()
  win.once('ready-to-show', () => win?.show())
  // If the page process dies (out of memory, a native crash), bring the window back instead of leaving it blank.
  win.webContents.on('render-process-gone', (_e, d) => {
    console.error('render-process-gone', d.reason)
    if (d.reason !== 'clean-exit') setTimeout(() => win?.reload(), 300)
  })
  // Links open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

const withKeyFlag = (s: Settings): Settings => ({
  ...s,
  providers: s.providers.map((p) => ({ ...p, hasKey: hasKey(p.id) || Boolean(envKeyFor(p.baseUrl)) }))
})

// ---------------- settings & providers
ipcMain.handle('settings:get', () => withKeyFlag(loadSettings()))
ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => {
  const s = updateSettings(patch)
  if (patch.pythonPath) kernel.stop()
  if (patch.theme) applyTheme()
  return withKeyFlag(s)
})
ipcMain.handle('providers:detect', () => detectProviders())
ipcMain.handle('providers:probe', (_e, req: ProbeRequest) => probe(req))
ipcMain.handle('providers:connect', async (_e, req: ConnectRequest) => withKeyFlag(await connect(req)))
ipcMain.handle('providers:select', (_e, id: string, model: string) => withKeyFlag(selectModel(id, model)))
ipcMain.handle('providers:setModel', (_e, id: string, model: string, enabled: boolean) => withKeyFlag(setModelEnabled(id, model, enabled)))
ipcMain.handle('providers:setAllModels', (_e, id: string, enabled: boolean) => withKeyFlag(setAllModels(id, enabled)))
ipcMain.handle('providers:detectAll', async () => {
  const r = await autoDetectModels()
  return { ...r, settings: withKeyFlag(loadSettings()) }
})
ipcMain.handle('providers:refreshModels', async (_e, id: string) => withKeyFlag(await refreshModels(id)))
ipcMain.handle('providers:updateKey', async (_e, id: string, key: string) => withKeyFlag(await updateKey(id, key)))
ipcMain.handle('providers:save', (_e, cfg: ProviderConfig, key?: string | null) => {
  const s = loadSettings()
  const p = { ...cfg, id: cfg.id || randomUUID() }
  delete p.hasKey
  const i = s.providers.findIndex((x) => x.id === p.id)
  if (i >= 0) s.providers[i] = { ...s.providers[i], ...p }
  else s.providers.push(p)
  if (key !== undefined) setKey(p.id, key)
  if (!s.activeProviderId) s.activeProviderId = p.id
  return withKeyFlag(saveSettings(s))
})
ipcMain.handle('providers:remove', (_e, id: string) => {
  const s = loadSettings()
  s.providers = s.providers.filter((p) => p.id !== id)
  if (s.activeProviderId === id) s.activeProviderId = s.providers[0]?.id
  setKey(id, null)
  return withKeyFlag(saveSettings(s))
})
ipcMain.handle('providers:test', async (_e, id: string) => {
  const s = loadSettings()
  const p = s.providers.find((x) => x.id === id)
  if (!p) throw new Error('Provider not found')
  if (s.privacyMode === 'strict' && effectiveLocality(p, p.model) === 'cloud') {
    return withKeyFlag(s) // strict mode: do not contact cloud providers at all
  }
  audit({ kind: 'llm-request', provider: p.name, locality: p.locality, detail: 'Format test (fixed prompt, no data)' })
  p.lastTest = await testProvider(p)
  return withKeyFlag(saveSettings(s))
})
ipcMain.handle('providers:models', async (_e, id: string) => {
  const p = loadSettings().providers.find((x) => x.id === id)
  if (!p?.baseUrl) return []
  return listModels(p.baseUrl, getKey(p.id) ?? envKeyFor(p.baseUrl))
})

// ---------------- startup device check
ipcMain.handle('setup:check', () => checkDevice())
ipcMain.handle('setup:install', async (e, pkgs: string[]) => {
  audit({ kind: 'install', detail: { packages: pkgs } })
  const ok = await installPackages(pkgs, (line) => {
    if (!e.sender.isDestroyed()) e.sender.send('setup:log', line)
  })
  if (ok) kernel.stop() // the next start picks up the new packages
  return ok
})

// ---------------- model connectors
ipcMain.handle('connectors:list', () => connectorInfo())
ipcMain.handle('connectors:save', (_e, id: ConnectorId, patch: Partial<ConnectorConfig>) => saveConnector(id, patch))
ipcMain.handle('connectors:install', async (e, id: ConnectorId) => {
  audit({ kind: 'install', detail: { connector: id } })
  const ok = await installConnector(id, (line) => {
    if (!e.sender.isDestroyed()) e.sender.send('setup:log', line)
  })
  kernel.stop() // the next start picks up new packages and settings
  return ok
})
ipcMain.handle('connectors:pickFolder', async (_e, title?: string) => {
  const r = await dialog.showOpenDialog(win!, { title: title || 'Choose a folder', properties: ['openDirectory'] })
  return r.canceled ? null : r.filePaths[0]
})

// ---------------- kernel & data
ipcMain.handle('kernel:start', () => kernel.start())
ipcMain.handle('kernel:restart', () => kernel.restart())
ipcMain.handle('kernel:exec', async (_e, code: string) => {
  const r = await kernel.exec(code)
  audit({ kind: 'kernel-exec', detail: { code, ok: r.ok, ms: r.durationMs, by: 'user' } })
  return r
})
ipcMain.handle('kernel:datasets', () => kernel.datasets())
ipcMain.handle('data:open', async () => {
  const r = await dialog.showOpenDialog(win!, {
    title: 'Open a table',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Tables', extensions: ['csv', 'tsv', 'txt', 'xlsx', 'xls', 'parquet'] }]
  })
  if (r.canceled) return []
  const out = []
  for (const f of r.filePaths) {
    const prof = await kernel.load(f)
    audit({ kind: 'dataset-load', detail: { file: f, rows: prof.rows, cols: prof.cols } })
    out.push(prof)
  }
  return out
})
ipcMain.handle('data:openFolder', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Open a folder of tables', properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return null
  const res = await kernel.loadFolder(r.filePaths[0])
  audit({ kind: 'dataset-load', detail: { folder: res.folder, tables: res.tables.length, skipped: res.skipped.length } })
  return res
})
ipcMain.handle('data:loadFolder', async (_e, path: string) => {
  const res = await kernel.loadFolder(path)
  audit({ kind: 'dataset-load', detail: { folder: res.folder, tables: res.tables.length, skipped: res.skipped.length } })
  return res
})
ipcMain.handle('data:folders', () => kernel.folders())
ipcMain.handle('data:close', async (_e, target: { names?: string[]; folder?: string }) => {
  const closed = await kernel.close(target)
  audit({ kind: 'dataset-close', detail: { tables: closed, folder: target.folder } })
  return closed
})
ipcMain.handle('data:load', async (_e, path: string, name?: string, sheet?: string) => {
  const prof = await kernel.load(path, name, sheet)
  audit({ kind: 'dataset-load', detail: { file: path, rows: prof.rows, cols: prof.cols } })
  return prof
})
ipcMain.handle('data:sample', async () => {
  const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
  return kernel.load(join(base, 'samples', 'synthetic_diabetes_cohort.csv'), 'cohort')
})

// ---------------- agent
ipcMain.handle('agent:run', async (e, sessionId: string, question: string, scope?: AgentScope, ds?: boolean) => {
  const emit = (event: AgentEvent): void => {
    if (!e.sender.isDestroyed()) e.sender.send('agent:event', { sessionId, event })
  }
  await runAgent(sessionId, question, scope, { emit }, { ds: ds === true })
})
ipcMain.handle('agent:cancel', (_e, sessionId: string) => cancelRun(sessionId))

// ---------------- agent projects
ipcMain.handle('agents:list', () => listProjects())
ipcMain.handle('agents:library', () => listLibrary())
ipcMain.handle('agents:librarySave', (_e, a: SavedAgent) => saveToLibrary(a))
ipcMain.handle('agents:libraryUsage', (_e, id: string) => libraryUsage(String(id)))
ipcMain.handle('agents:libraryRemove', (_e, id: string) => deleteSavedAgent(String(id), (pid) => cancelProject(pid)))
ipcMain.handle('agents:search', (_e, q: string) => searchProjects(String(q ?? '')))
ipcMain.handle('agents:get', (_e, id: string) => getProject(id))
ipcMain.handle('agents:save', (_e, p: AgentProject) => saveProject(p))
ipcMain.handle('agents:delete', (_e, id: string) => {
  cancelProject(id)
  deleteProject(id)
  return listProjects()
})
ipcMain.handle('finder:search', (_e, q: string, id: number) => searchDatasets(q, (source, results, ok) => win?.webContents.send('finder:found', { id, source, results, ok })))
ipcMain.handle('finder:bookmarks', () => bookmarks())
ipcMain.handle('finder:bookmark', (_e, r: FinderResult, on: boolean) => setBookmark(r, on))
ipcMain.handle('finder:details', (_e, key: string) => datasetDetails(key))
ipcMain.handle('finder:download', (_e, key: string, file: string) => downloadDataset(key, file, (done, total) => win?.webContents.send('finder:progress', { done, total })))
ipcMain.handle('finder:cancel', () => cancelDownload())
ipcMain.handle('finder:folder', () => chosenFolder() ?? null)
ipcMain.handle('finder:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Where should datasets be saved?', properties: ['openDirectory', 'createDirectory'], defaultPath: chosenFolder() })
  if (!r.canceled && r.filePaths[0]) setFolder(r.filePaths[0])
  return chosenFolder() ?? null
})
ipcMain.handle('finder:defaultFolder', () => setFolder(undefined))
ipcMain.handle('finder:parquetReady', () => parquetReady())
ipcMain.handle('agents:pickFiles', async () => {
  const r = await dialog.showOpenDialog(win!, {
    title: 'Attach tables to this project',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Tables', extensions: ['xlsx', 'xlsm', 'xls', 'csv', 'tsv', 'txt', 'parquet'] }]
  })
  if (r.canceled) return []
  const out: { path: string; sheets: string[] }[] = []
  for (const path of r.filePaths) out.push({ path, sheets: await sheetsOf(path).catch(() => []) })
  return out
})
ipcMain.handle('agents:attach', (_e, picks: { path: string; sheets?: string[] }[]) => attachFiles(picks))
ipcMain.handle('agents:prepare', (_e, p: Pick<AgentProject, 'id' | 'files' | 'folders'>) => prepareProject(p))
ipcMain.handle('agents:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Add a folder to this project', properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return null
  return { path: r.filePaths[0], count: scanFolder(r.filePaths[0]).length }
})
ipcMain.handle('agents:attachFolder', (_e, path: string, access: 'read' | 'write') => attachFolder(String(path), access === 'write' ? 'write' : 'read'))
ipcMain.handle('agents:scanFolder', (_e, path: string) => scanFolder(String(path)))
ipcMain.handle('agents:run', async (e, project: AgentProject, message: string, phase: 'plan' | 'run', agentId?: string, goalRun?: GoalRun) => {
  const emit = (event: ProjectEvent): void => {
    if (!e.sender.isDestroyed()) e.sender.send('agents:event', { projectId: project.id, event })
  }
  // Each agent keeps its own conversation with the AI; the first agent keeps the project's id.
  const agent = agentById(project, agentId)
  await runProject({ id: project.id, files: project.files, folders: project.folders, look: agent.look, autonomy: agent.autonomy, agentId: agent.id, memory: project.memory }, message, phase, { emit }, agent.id === MAIN_AGENT ? project.id : `${project.id}-${agent.id}`, goalRun)
})
ipcMain.handle('agents:cancel', (_e, id: string) => cancelProject(id))
ipcMain.handle('agents:decide', (_e, proposalId: string, approve: boolean) => decideProposal(proposalId, approve))
ipcMain.handle('agents:undo', (_e, projectId: string, p: Proposal) => undoProposal(projectId, p))

// ---------------- sessions (analysis history)
ipcMain.handle('sessions:list', () => listSessions())
ipcMain.handle('sessions:get', (_e, id: string) => getSession(id))
ipcMain.handle('sessions:save', (_e, s: Session) => saveSession(s))
ipcMain.handle('sessions:patch', (_e, id: string, patch: { title?: string; pinned?: boolean }) => {
  patchSession(id, patch)
  return listSessions()
})
ipcMain.handle('sessions:search', (_e, q: string) => searchSessions(q))
ipcMain.handle('sessions:delete', (_e, id: string) => {
  cancelRun(id)
  deleteSession(id)
  return listSessions()
})

// ---------------- dashboards
ipcMain.handle('dash:list', () => listDashboards())
ipcMain.handle('dash:get', (_e, id: string) => getDashboard(id))
ipcMain.handle('dash:save', (_e, d: Dashboard) => saveDashboard(d))
ipcMain.handle('dash:delete', (_e, id: string) => {
  deleteDashboard(id)
  return listDashboards()
})
ipcMain.handle('dash:panel', (_e, type: PanelType, spec: PanelSpec) => computePanel(type, spec))
ipcMain.handle('dash:refresh', (_e, d: Dashboard) => refreshDashboard(d))
ipcMain.handle('dash:suggest', (_e, table: string, request: string, agent?: Parameters<typeof suggestPanels>[2], existing?: string[], history?: Parameters<typeof suggestPanels>[4]) => suggestPanels(table, request, agent, existing, history))
ipcMain.handle('dash:export', async (_e, d: Dashboard, format: DashFormat) => {
  const label = { html: 'Web page', pdf: 'PDF document', png: 'PNG image' }[format]
  const base = (d.title || 'dashboard').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'dashboard'
  const r = await dialog.showSaveDialog(win!, {
    title: `Export dashboard as ${format.toUpperCase()}`,
    defaultPath: `${base}.${format}`,
    filters: [{ name: label, extensions: [format] }]
  })
  if (r.canceled || !r.filePath) return null
  if (format === 'html') writeFileSync(r.filePath, dashboardHtml(d), 'utf-8')
  else writeFileSync(r.filePath, await renderDashboard(d, format))
  audit({
    kind: 'export',
    detail: { file: r.filePath, type: `dashboard-${format}`, panels: d.panels.length, pinnedFigures: d.panels.filter((p) => p.data.kind === 'image' || p.data.kind === 'html').length, aggregatesOnly: true }
  })
  return r.filePath
})
ipcMain.handle('shell:reveal', (_e, path: string) => shell.showItemInFolder(path))

// ---------------- audit & export
ipcMain.handle('audit:read', () => readAudit())
ipcMain.handle('audit:open', () => shell.openPath(auditFolder()))
ipcMain.handle('notebook:export', async (_e, cells: Cell[]) => {
  const r = await dialog.showSaveDialog(win!, {
    title: 'Export notebook',
    defaultPath: 'neurotabs-analysis.ipynb',
    filters: [{ name: 'Jupyter notebook', extensions: ['ipynb'] }]
  })
  if (r.canceled || !r.filePath) return null
  const nb = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, neurotabs: { exported: new Date().toISOString() } },
    cells: [
      {
        cell_type: 'markdown',
        metadata: {},
        source: ['# NeuroTabs Studio analysis\n', '\n', 'Exported code and notes only. Results, which may contain your data, are not included. Re-run to reproduce.']
      },
      ...cells.map((c) =>
        c.kind === 'text'
          ? { cell_type: 'markdown', metadata: {}, source: c.source.split(/(?<=\n)/) }
          : {
              cell_type: 'code',
              metadata: { neurotabs_origin: c.origin },
              execution_count: null,
              outputs: [],
              source: c.source.split(/(?<=\n)/)
            }
      )
    ]
  }
  writeFileSync(r.filePath, JSON.stringify(nb, null, 1), 'utf-8')
  audit({ kind: 'export', detail: { file: r.filePath, cells: cells.length, outputsIncluded: false } })
  return r.filePath
})
// ---------------- charts & images
ipcMain.handle('image:save', async (_e, base64: string, name: string) => {
  const r = await dialog.showSaveDialog(win!, {
    title: 'Export image',
    defaultPath: `${(name || 'chart').replace(/[^\w.-]+/g, '_')}.png`,
    filters: [{ name: 'PNG image', extensions: ['png'] }]
  })
  if (r.canceled || !r.filePath) return null
  writeFileSync(r.filePath, Buffer.from(base64, 'base64'))
  audit({ kind: 'export', detail: { file: r.filePath, type: 'image' } })
  return r.filePath
})
ipcMain.handle('image:copy', (_e, base64: string) => {
  clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(base64, 'base64')))
  return true
})
ipcMain.handle('shell:open', (_e, url: string) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url)
})

if (process.platform === 'win32') app.setAppUserModelId('com.neurotabs.studio')

app.whenReady().then(() => {
  createWindow()
  // Find new models by itself (local servers, and cloud ones the user connected) a moment after start.
  setTimeout(() => autoDetectModels().catch(() => {}), 4000)
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})
app.on('window-all-closed', () => {
  kernel.stop()
  if (process.platform !== 'darwin') app.quit()
})
