import { app } from 'electron'
import { ChildProcessWithoutNullStreams, spawn } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { createInterface } from 'readline'
import type { ProjectInfo, Proposal } from '../shared/agents'
import type { DatasetProfile, ExecResult, FolderInfo, FolderLoadResult, PanelData, PanelSpec, PanelType } from '../shared/types'
import { dataDir, loadSettings } from './store'

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void }

/** Manages the local Python process that holds the data and runs all analysis code. */
class Kernel {
  private proc?: ChildProcessWithoutNullStreams
  private pending = new Map<number, Pending>()
  private nextId = 1
  private ready?: Promise<{ python: string }>
  private stderrTail = ''

  private scriptPath(): string {
    const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
    return join(base, 'python', 'kernel.py')
  }

  start(): Promise<{ python: string }> {
    if (this.ready) return this.ready
    const workDir = join(dataDir(), 'workspace')
    if (!existsSync(workDir)) mkdirSync(workDir, { recursive: true })
    const python = loadSettings().pythonPath
    this.stderrTail = ''
    this.ready = new Promise((resolve, reject) => {
      const proc = spawn(python, ['-u', this.scriptPath()], {
        cwd: workDir,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', MPLBACKEND: 'Agg' },
        windowsHide: true
      })
      this.proc = proc
      let started = false
      proc.on('error', (e) => {
        if (this.proc === proc) this.ready = undefined
        reject(new Error(`Could not start Python ("${python}"): ${e.message}`))
      })
      proc.stderr.on('data', (d) => {
        this.stderrTail = (this.stderrTail + d.toString()).slice(-4000)
      })
      proc.on('exit', (code) => {
        const err = new Error(`Python kernel stopped (exit ${code}). ${this.stderrTail.trim().split('\n').slice(-3).join(' ')}`)
        if (!started) reject(err)
        if (this.proc === proc) {
          for (const p of this.pending.values()) p.reject(err)
          this.pending.clear()
          this.proc = undefined
          this.ready = undefined
        }
      })
      createInterface({ input: proc.stdout }).on('line', (line) => {
        let msg: any
        try {
          msg = JSON.parse(line)
        } catch {
          return
        }
        if (msg.id === 0 && msg.ready) {
          started = true
          resolve({ python: msg.python })
          // Push connector settings into the fresh kernel.
          this.configure(loadSettings().connectors ?? {}).catch(() => {})
          return
        }
        const p = this.pending.get(msg.id)
        if (p) {
          this.pending.delete(msg.id)
          p.resolve(msg)
        }
      })
    })
    return this.ready
  }

  private async request<T = any>(payload: Record<string, unknown>): Promise<T> {
    await this.start()
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.proc!.stdin.write(JSON.stringify({ id, ...payload }) + '\n')
    })
  }

  async exec(code: string): Promise<ExecResult> {
    const r = await this.request({ cmd: 'exec', code })
    return { ok: r.ok, outputs: r.outputs ?? [], durationMs: r.durationMs ?? 0 }
  }

  async load(path: string, name?: string, sheet?: string): Promise<DatasetProfile> {
    const r = await this.request({ cmd: 'load', path, name, sheet })
    if (!r.ok) throw new Error(r.error)
    return r.profile
  }

  async loadFolder(path: string): Promise<FolderLoadResult> {
    const r = await this.request({ cmd: 'load_folder', path })
    if (!r.ok) throw new Error(r.error)
    const { ok: _ok, id: _id, ...result } = r
    return result as FolderLoadResult
  }

  /** Close tables (or a whole folder) in memory. Files on disk are not touched. */
  async close(target: { names?: string[]; folder?: string }): Promise<string[]> {
    const r = await this.request({ cmd: 'close', ...target })
    if (!r.ok) throw new Error(r.error)
    return r.closed
  }

  async folders(): Promise<FolderInfo[]> {
    const r = await this.request({ cmd: 'folders' })
    if (!r.ok) throw new Error(r.error)
    return r.folders
  }

  async datasets(): Promise<DatasetProfile[]> {
    const r = await this.request({ cmd: 'datasets' })
    if (!r.ok) throw new Error(r.error)
    return r.datasets
  }

  /** Aggregates for one dashboard panel, computed from an open table. Never rows. */
  async dashPanel(ptype: PanelType, spec: PanelSpec): Promise<{ data: PanelData; title: string; subtitle: string }> {
    const r = await this.request({ cmd: 'dash_panel', ptype, spec })
    if (!r.ok) throw new Error(r.error)
    return { data: r.data, title: r.title, subtitle: r.subtitle }
  }

  // ---- project agents (python/nt_agent.py)
  async agentSetup(tables: Record<string, { path: string; sheet?: string | null; readonly?: boolean }>, outDir: string | null): Promise<void> {
    await this.request({ cmd: 'agent_setup', tables, outDir })
  }

  async agentInfo(): Promise<ProjectInfo['tables']> {
    const r = await this.request({ cmd: 'agent_info' })
    if (!r.ok) throw new Error(r.error)
    return r.tables
  }

  async agentSheets(path: string): Promise<string[]> {
    const r = await this.request({ cmd: 'agent_sheets', path })
    if (!r.ok) throw new Error(r.error)
    return r.sheets
  }

  /** Changes staged by the last code run (previews only). */
  async agentCollect(): Promise<Proposal[]> {
    const r = await this.request({ cmd: 'agent_collect' })
    return r.proposals ?? []
  }

  async agentDiscard(ids: string[]): Promise<void> {
    await this.request({ cmd: 'agent_discard', ids })
  }

  async agentApply(id: string, snapshotDir: string): Promise<{ resultPath: string; snapshot: string | null; copy: boolean }> {
    const r = await this.request({ cmd: 'agent_apply', change: id, snapshotDir })
    if (!r.ok) throw new Error(r.error)
    return r
  }

  async configure(connectors: unknown): Promise<void> {
    await this.request({ cmd: 'configure', connectors })
  }

  async connectorStatus(): Promise<Record<string, boolean>> {
    const r = await this.request({ cmd: 'connector_status' })
    return r.status ?? {}
  }

  async restart(): Promise<{ python: string }> {
    this.stop()
    return this.start()
  }

  /** Interrupting a running cell = restarting the process (variables are lost). */
  stop(): void {
    for (const p of this.pending.values()) p.reject(new Error('Kernel was restarted.'))
    this.pending.clear()
    this.proc?.kill()
    this.proc = undefined
    this.ready = undefined
  }
}

export const kernel = new Kernel()
