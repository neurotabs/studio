import type { AgentProject, AgentProjectMeta, ProjectEvent, ProjectFile, ProjectInfo, Proposal } from '@shared/agents'
import type {
  AgentScope, AuditEntry, FolderInfo, FolderLoadResult, Session, SessionEvent, SessionMeta, Cell, DatasetProfile, DetectedProvider, ExecResult,
  Dashboard, DashboardMeta, DashFormat, DashSuggestResult, PanelData, PanelSpec, PanelType,
  ConnectorConfig, ConnectorId, ConnectorInfo, ConnectorsConfig, ConnectRequest, ProbeRequest, ProbeResult, ProviderConfig, Settings, SetupReport
} from '@shared/types'

export interface Api {
  getSettings(): Promise<Settings>
  updateSettings(patch: Partial<Settings>): Promise<Settings>
  detectProviders(): Promise<DetectedProvider[]>
  saveProvider(cfg: Partial<ProviderConfig>, key?: string | null): Promise<Settings>
  removeProvider(id: string): Promise<Settings>
  testProvider(id: string): Promise<Settings>
  probeProvider(req: ProbeRequest): Promise<ProbeResult>
  connectProvider(req: ConnectRequest): Promise<Settings>
  selectModel(id: string, model: string): Promise<Settings>
  setModelEnabled(id: string, model: string, enabled: boolean): Promise<Settings>
  setAllModels(id: string, enabled: boolean): Promise<Settings>
  refreshModels(id: string): Promise<Settings>
  updateKey(id: string, key: string): Promise<Settings>
  listModels(id: string): Promise<string[]>
  checkDevice(): Promise<SetupReport>
  installPackages(pkgs: string[]): Promise<boolean>
  onSetupLog(cb: (line: string) => void): () => void
  listConnectors(): Promise<ConnectorInfo[]>
  saveConnector(id: ConnectorId, patch: Partial<ConnectorConfig>): Promise<ConnectorsConfig>
  pickFolder(title?: string): Promise<string | null>
  installConnector(id: ConnectorId): Promise<boolean>
  startKernel(): Promise<{ python: string }>
  restartKernel(): Promise<{ python: string }>
  exec(code: string): Promise<ExecResult>
  datasets(): Promise<DatasetProfile[]>
  openData(): Promise<DatasetProfile[]>
  loadSample(): Promise<DatasetProfile>
  runAgent(sessionId: string, q: string, scope?: AgentScope, ds?: boolean): Promise<void>
  cancelAgent(sessionId: string): Promise<void>
  onAgentEvent(cb: (e: SessionEvent) => void): () => void
  loadTable(path: string, name?: string, sheet?: string): Promise<DatasetProfile>
  openFolder(): Promise<FolderLoadResult | null>
  loadFolder(path: string): Promise<FolderLoadResult>
  setTextZoom(factor: number): void
  closeData(target: { names?: string[]; folder?: string }): Promise<string[]>
  folders(): Promise<FolderInfo[]>
  listAgentProjects(): Promise<AgentProjectMeta[]>
  getAgentProject(id: string): Promise<AgentProject | null>
  saveAgentProject(p: AgentProject): Promise<void>
  deleteAgentProject(id: string): Promise<AgentProjectMeta[]>
  pickAgentFiles(): Promise<{ path: string; sheets: string[] }[]>
  attachAgentFiles(picks: { path: string; sheets?: string[] }[]): Promise<ProjectFile[]>
  prepareAgentProject(files: ProjectFile[]): Promise<ProjectInfo>
  runAgentProject(project: AgentProject, message: string, phase: 'plan' | 'run', agentId?: string): Promise<void>
  cancelAgentProject(id: string): Promise<void>
  decideProposal(proposalId: string, approve: boolean): Promise<void>
  undoProposal(projectId: string, p: Proposal): Promise<Proposal>
  onProjectEvent(cb: (e: { projectId: string; event: ProjectEvent }) => void): () => void
  listSessions(): Promise<SessionMeta[]>
  getSession(id: string): Promise<Session | null>
  saveSession(s: Session): Promise<void>
  deleteSession(id: string): Promise<SessionMeta[]>
  patchSession(id: string, patch: { title?: string; pinned?: boolean }): Promise<SessionMeta[]>
  searchSessions(q: string): Promise<string[]>
  listDashboards(): Promise<DashboardMeta[]>
  getDashboard(id: string): Promise<Dashboard | null>
  saveDashboard(d: Dashboard): Promise<Dashboard>
  deleteDashboard(id: string): Promise<DashboardMeta[]>
  computePanel(type: PanelType, spec: PanelSpec): Promise<{ data: PanelData; title: string; subtitle: string }>
  refreshDashboard(d: Dashboard): Promise<{ dashboard: Dashboard; refreshed: number; failed: string[] }>
  suggestPanels(table: string, request: string): Promise<DashSuggestResult>
  exportDashboard(d: Dashboard, format: DashFormat): Promise<string | null>
  revealFile(path: string): Promise<void>
  readAudit(): Promise<AuditEntry[]>
  openAuditFolder(): Promise<void>
  exportNotebook(cells: Cell[]): Promise<string | null>
  openExternal(url: string): Promise<void>
  saveImage(base64: string, name: string): Promise<string | null>
  copyImage(base64: string): Promise<boolean>
}

declare global {
  interface Window { api: Api }
}

export const api: Api = window.api

/** Electron wraps errors thrown in the main process; keep only the useful part. */
export function errText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export const uid = (): string => Math.random().toString(36).slice(2, 10)
