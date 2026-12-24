import { useEffect, useRef, useState } from 'react'
import { newDashboard, newPanel } from '@shared/dashPage'
import type { DashboardMeta, PanelData, PanelType } from '@shared/types'
import { api, errText } from '../api'
import { IGrid, IPin } from './Icons'

/** Pin a figure or table from an analysis to a dashboard (an existing one, or a new one). */
export function PinButton({ type, data, title, className = '' }: { type: PanelType; data: PanelData; title: string; className?: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<DashboardMeta[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    api.listDashboards().then(setList)
    const away = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', away)
    return () => window.removeEventListener('mousedown', away)
  }, [open])

  const pin = async (id?: string): Promise<void> => {
    setOpen(false)
    try {
      const d = id ? await api.getDashboard(id) : newDashboard('My dashboard', document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
      if (!d) throw new Error('Dashboard not found')
      const panel = newPanel(type, data, title, { color: d.panels.length % 3 })
      await api.saveDashboard({ ...d, panels: [...d.panels, panel] })
      setMsg(`Pinned to ${d.title || 'dashboard'}`)
    } catch (e) {
      setMsg(errText(e))
    }
    window.setTimeout(() => setMsg(null), 2200)
  }

  return (
    <div className={`pinwrap ${className}`} ref={ref}>
      <button onClick={() => setOpen((v) => !v)} title="Pin to a dashboard">
        <IPin size={13} /> Pin
      </button>
      {open && (
        <div className="pinmenu">
          <div className="pop-label">Pin to dashboard</div>
          {list.map((d) => (
            <button key={d.id} onClick={() => pin(d.id)}>
              <IGrid size={13} /> {d.title || 'Untitled dashboard'}
            </button>
          ))}
          <button onClick={() => pin()}>
            <IPin size={13} /> New dashboard
          </button>
        </div>
      )}
      {msg && <div className="img-flash">{msg}</div>}
    </div>
  )
}
