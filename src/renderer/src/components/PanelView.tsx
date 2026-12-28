import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { panelBody } from '@shared/dashCharts'
import type { Panel } from '@shared/types'

/** One panel's chart or table, drawn at the size its box really has (so text stays sharp when it is resized). */
function PanelBodyImpl({ panel, uid }: { panel: Panel; uid: string }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [still, setStill] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      setSize((s) => (s && Math.abs(s.w - width) < 1 && Math.abs(s.h - height) < 1 ? s : { w: width, h: height }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // The entrance animation plays once; later redraws (resizing, editing) do not replay it.
  useEffect(() => {
    const t = window.setTimeout(() => setStill(true), 2200)
    return () => window.clearTimeout(t)
  }, [])

  const html = useMemo(() => (size && size.w > 40 && size.h > 30 ? panelBody(panel, size.w, size.h, uid) : ''), [panel, size, uid])
  return <div ref={ref} className={`pbody ${still ? 'still' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />
}

/** Panels that did not change are not drawn again when something else on the page changes. */
export const PanelBody = memo(PanelBodyImpl)

/** Hover tooltips for every chart inside root (the exported page does the same with a small script). */
export function useChartTips(root: React.RefObject<HTMLElement>): void {
  useEffect(() => {
    const el = root.current
    if (!el) return
    const tip = document.createElement('div')
    tip.className = 'dtip'
    document.body.appendChild(tip)
    const move = (e: MouseEvent): void => {
      const t = (e.target as Element | null)?.closest?.('[data-tip]')
      if (!t) {
        tip.className = 'dtip'
        return
      }
      const parts = (t.getAttribute('data-tip') ?? '').split('\n')
      tip.textContent = ''
      const b = document.createElement('b')
      b.textContent = parts[0]
      tip.appendChild(b)
      for (const line of parts.slice(1)) {
        const s = document.createElement('span')
        s.textContent = line
        tip.appendChild(s)
      }
      tip.className = 'dtip on'
      let x = e.clientX + 14
      let y = e.clientY + 14
      if (x + tip.offsetWidth > innerWidth - 8) x = e.clientX - tip.offsetWidth - 14
      if (y + tip.offsetHeight > innerHeight - 8) y = e.clientY - tip.offsetHeight - 14
      tip.style.left = `${Math.max(8, x)}px`
      tip.style.top = `${Math.max(8, y)}px`
    }
    const leave = (): void => {
      tip.className = 'dtip'
    }
    el.addEventListener('mousemove', move)
    el.addEventListener('mouseleave', leave)
    return () => {
      el.removeEventListener('mousemove', move)
      el.removeEventListener('mouseleave', leave)
      tip.remove()
    }
  }, [root])
}
