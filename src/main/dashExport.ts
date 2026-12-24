import { BrowserWindow } from 'electron'
import { rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { CANVAS_PX, dashboardHtml } from '../shared/dashPage'
import type { Dashboard } from '../shared/types'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Windows keeps the page file locked for a moment after its window closes, so delete it a little later. */
function removeLater(path: string, tries = 5): void {
  const t = setTimeout(() => {
    try {
      rmSync(path, { force: true })
    } catch {
      if (tries > 0) removeLater(path, tries - 1)
    }
  }, 1500)
  t.unref()
}

/**
 * Draw the dashboard in a hidden window and turn it into a PNG or a one-page PDF.
 * The page is the same one the HTML export saves (with animation off), so all three look alike.
 */
export async function renderDashboard(d: Dashboard, format: 'png' | 'pdf'): Promise<Buffer> {
  const tmp = join(tmpdir(), `neurotabs-dash-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`)
  writeFileSync(tmp, dashboardHtml(d, { still: true }), 'utf-8')
  const win = new BrowserWindow({
    show: false,
    width: CANVAS_PX,
    height: 900,
    useContentSize: true,
    backgroundColor: d.theme === 'dark' ? '#0a0e18' : '#f3f5fa',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: false }
  })
  try {
    await win.loadFile(tmp)
    await wait(350) // fonts and layout settle
    const height: number = await win.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)')
    if (format === 'pdf') {
      win.setContentSize(CANVAS_PX, height)
      await wait(150)
      return await win.webContents.printToPDF({
        printBackground: true,
        pageSize: { width: CANVAS_PX / 96, height: (height + 2) / 96 },
        margins: { marginType: 'none' }
      })
    }
    // PNG at twice the size so text stays sharp.
    win.webContents.setZoomFactor(2)
    win.setContentSize(CANVAS_PX * 2, height * 2)
    await wait(450)
    const img = await win.webContents.capturePage()
    return img.toPNG()
  } finally {
    win.destroy()
    removeLater(tmp)
  }
}
