import { contextBridge, ipcRenderer, IpcRendererEvent, webFrame } from 'electron'
import type { SessionEvent } from '../shared/types'

const invoke = ipcRenderer.invoke.bind(ipcRenderer)

function on<T>(channel: string, cb: (v: T) => void): () => void {
  const fn = (_e: IpcRendererEvent, v: T): void => cb(v)
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

const api = {
  getSettings: () => invoke('settings:get'),
  updateSettings: (patch: unknown) => invoke('settings:update', patch),
  detectProviders: () => invoke('providers:detect'),
  saveProvider: (cfg: unknown, key?: string | null) => invoke('providers:save', cfg, key),
  removeProvider: (id: string) => invoke('providers:remove', id),
  testProvider: (id: string) => invoke('providers:test', id),
  probeProvider: (req: unknown) => invoke('providers:probe', req),
  connectProvider: (req: unknown) => invoke('providers:connect', req),
  selectModel: (id: string, model: string) => invoke('providers:select', id, model),
  setModelEnabled: (id: string, model: string, enabled: boolean) => invoke('providers:setModel', id, model, enabled),
  setAllModels: (id: string, enabled: boolean) => invoke('providers:setAllModels', id, enabled),
  refreshModels: (id: string) => invoke('providers:refreshModels', id),
  detectModels: () => invoke('providers:detectAll'),
  updateKey: (id: string, key: string) => invoke('providers:updateKey', id, key),
  listModels: (id: string) => invoke('providers:models', id),

  checkDevice: () => invoke('setup:check'),
  installPackages: (pkgs: string[]) => invoke('setup:install', pkgs),
  onSetupLog: (cb: (line: string) => void) => on('setup:log', cb),
  listConnectors: () => invoke('connectors:list'),
  saveConnector: (id: string, patch: unknown) => invoke('connectors:save', id, patch),
  pickFolder: (title?: string) => invoke('connectors:pickFolder', title),
  installConnector: (id: string) => invoke('connectors:install', id),
  startKernel: () => invoke('kernel:start'),
  restartKernel: () => invoke('kernel:restart'),
  exec: (code: string) => invoke('kernel:exec', code),
  datasets: () => invoke('kernel:datasets'),
  openData: () => invoke('data:open'),
  loadSample: () => invoke('data:sample'),

  runAgent: (sessionId: string, q: string, scope?: unknown, ds?: boolean) => invoke('agent:run', sessionId, q, scope, ds),
  cancelAgent: (sessionId: string) => invoke('agent:cancel', sessionId),
  onAgentEvent: (cb: (e: SessionEvent) => void) => on('agent:event', cb),
  loadTable: (path: string, name?: string, sheet?: string) => invoke('data:load', path, name, sheet),
  openFolder: () => invoke('data:openFolder'),
  loadFolder: (path: string) => invoke('data:loadFolder', path),
  /** Scale the whole interface (text included), 1 = normal. */
  setTextZoom: (factor: number): void => webFrame.setZoomFactor(factor),
  closeData: (target: { names?: string[]; folder?: string }) => invoke('data:close', target),
  folders: () => invoke('data:folders'),

  pickAgentFolder: () => invoke('agents:pickFolder'),
  attachAgentFolder: (path: string, access: string) => invoke('agents:attachFolder', path, access),
  scanAgentFolder: (path: string) => invoke('agents:scanFolder', path),
  agentLibrary: () => invoke('agents:library'),
  saveAgentToLibrary: (a: unknown) => invoke('agents:librarySave', a),
  removeAgentFromLibrary: (id: string) => invoke('agents:libraryRemove', id),
  agentLibraryUsage: (id: string) => invoke('agents:libraryUsage', id),
  listAgentProjects: () => invoke('agents:list'),
  searchAgentProjects: (q: string) => invoke('agents:search', q),
  getAgentProject: (id: string) => invoke('agents:get', id),
  saveAgentProject: (p: unknown) => invoke('agents:save', p),
  deleteAgentProject: (id: string) => invoke('agents:delete', id),
  pickAgentFiles: () => invoke('agents:pickFiles'),
  attachAgentFiles: (picks: unknown) => invoke('agents:attach', picks),
  prepareAgentProject: (p: unknown) => invoke('agents:prepare', p),
  runAgentProject: (project: unknown, message: string, phase: string, agentId?: string, goalRun?: unknown) => invoke('agents:run', project, message, phase, agentId, goalRun),
  cancelAgentProject: (id: string) => invoke('agents:cancel', id),
  decideProposal: (proposalId: string, approve: boolean) => invoke('agents:decide', proposalId, approve),
  undoProposal: (projectId: string, p: unknown) => invoke('agents:undo', projectId, p),
  onProjectEvent: (cb: (e: { projectId: string; event: unknown }) => void) => on('agents:event', cb),

  searchDatasets: (q: string, id: number) => invoke('finder:search', q, id),
  onSourceFound: (cb: (p: unknown) => void) => on('finder:found', cb),
  bookmarks: () => invoke('finder:bookmarks'),
  setBookmark: (r: unknown, save: boolean) => invoke('finder:bookmark', r, save),
  datasetDetails: (key: string) => invoke('finder:details', key),
  downloadDataset: (key: string, file: string) => invoke('finder:download', key, file),
  cancelDownload: () => invoke('finder:cancel'),
  downloadFolder: () => invoke('finder:folder'),
  pickDownloadFolder: () => invoke('finder:pickFolder'),
  useDefaultDownloadFolder: () => invoke('finder:defaultFolder'),
  parquetReady: () => invoke('finder:parquetReady'),
  onDownloadProgress: (cb: (p: unknown) => void) => on('finder:progress', cb),

  listSessions: () => invoke('sessions:list'),
  getSession: (id: string) => invoke('sessions:get', id),
  saveSession: (s: unknown) => invoke('sessions:save', s),
  deleteSession: (id: string) => invoke('sessions:delete', id),
  patchSession: (id: string, patch: unknown) => invoke('sessions:patch', id, patch),
  searchSessions: (q: string) => invoke('sessions:search', q),

  listDashboards: () => invoke('dash:list'),
  getDashboard: (id: string) => invoke('dash:get', id),
  saveDashboard: (d: unknown) => invoke('dash:save', d),
  deleteDashboard: (id: string) => invoke('dash:delete', id),
  computePanel: (type: string, spec: unknown) => invoke('dash:panel', type, spec),
  refreshDashboard: (d: unknown) => invoke('dash:refresh', d),
  suggestPanels: (table: string, request: string, agent?: unknown, existing?: string[], history?: unknown) => invoke('dash:suggest', table, request, agent, existing, history),
  exportDashboard: (d: unknown, format: string) => invoke('dash:export', d, format),
  revealFile: (path: string) => invoke('shell:reveal', path),

  readAudit: () => invoke('audit:read'),
  openAuditFolder: () => invoke('audit:open'),
  exportNotebook: (cells: unknown) => invoke('notebook:export', cells),
  openExternal: (url: string) => invoke('shell:open', url),
  saveImage: (b64: string, name: string) => invoke('image:save', b64, name),
  copyImage: (b64: string) => invoke('image:copy', b64)
}

contextBridge.exposeInMainWorld('api', api)
export type Api = typeof api
