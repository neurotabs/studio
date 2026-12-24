// The dashboard page: palettes, theme, styles, defaults, the export HTML and what an export contains.
import { esc, panelBody } from './dashCharts'
import type { Dashboard, Panel, PanelType } from './types'
import { GENERATED_BANNER } from './types'

export interface Palette {
  id: string
  name: string
  colors: string[]
}

export const PALETTES: Palette[] = [
  { id: 'ocean', name: 'Ocean', colors: ['#4d8cff', '#2dd4bf', '#a78bfa', '#38bdf8', '#f5b94a', '#fb7185', '#34d399', '#818cf8'] },
  { id: 'sunset', name: 'Sunset', colors: ['#ff7a59', '#ffb340', '#ff5d8f', '#a855f7', '#fb923c', '#f43f5e', '#facc15', '#8b5cf6'] },
  { id: 'forest', name: 'Forest', colors: ['#34d399', '#a3e635', '#2dd4bf', '#fbbf24', '#60a5fa', '#f472b6', '#86efac', '#22d3ee'] },
  { id: 'violet', name: 'Violet', colors: ['#a78bfa', '#f472b6', '#60a5fa', '#c084fc', '#fb7185', '#38bdf8', '#e879f9', '#818cf8'] },
  { id: 'slate', name: 'Slate', colors: ['#7c93b8', '#4d8cff', '#a5b4cc', '#3f5575', '#7dd3fc', '#a5b4fc', '#64748b', '#cbd5e1'] }
]

export const paletteOf = (id: string): Palette => PALETTES.find((p) => p.id === id) ?? PALETTES[0]

export const ROW_PX = 84
export const GAP_PX = 16
export const CANVAS_PX = 1200

export interface TypeInfo {
  type: PanelType
  label: string
  hint: string
  w: number
  h: number
  /** Computed from a table (false: pinned or typed in). */
  computed: boolean
}

export const TYPES: TypeInfo[] = [
  { type: 'number', label: 'Number', hint: 'One key figure with its 95% interval', w: 3, h: 2, computed: true },
  { type: 'bar', label: 'Bars', hint: 'Compare groups', w: 6, h: 4, computed: true },
  { type: 'hbar', label: 'Horizontal bars', hint: 'Compare groups with long names', w: 6, h: 4, computed: true },
  { type: 'line', label: 'Line', hint: 'A trend over time or a range', w: 6, h: 4, computed: true },
  { type: 'area', label: 'Area', hint: 'A trend, filled in', w: 6, h: 4, computed: true },
  { type: 'donut', label: 'Donut', hint: 'Shares of a whole', w: 4, h: 4, computed: true },
  { type: 'hist', label: 'Histogram', hint: 'How one column is spread', w: 6, h: 4, computed: true },
  { type: 'heat', label: 'Heat map', hint: 'Two columns against each other', w: 6, h: 4, computed: true },
  { type: 'table', label: 'Summary table', hint: 'Mean (SD) or most common values', w: 6, h: 4, computed: true },
  { type: 'text', label: 'Note', hint: 'A title, a caveat or a source', w: 12, h: 2, computed: false }
]
export const typeInfo = (t: PanelType): TypeInfo => TYPES.find((x) => x.type === t) ?? { type: t, label: t === 'image' ? 'Figure' : t === 'html' ? 'Table' : t, hint: '', w: 6, h: 4, computed: false }

const rid = (): string => Math.random().toString(36).slice(2, 10)

export function newDashboard(title = 'Untitled dashboard', theme: 'dark' | 'light' = 'dark'): Dashboard {
  const now = new Date().toISOString()
  return { id: `d-${Date.now().toString(36)}-${rid()}`, title, theme, palette: 'ocean', panels: [], createdAt: now, updatedAt: now }
}

export function newPanel(type: PanelType, data: Panel['data'], title: string, extra: Partial<Panel> = {}): Panel {
  const info = typeInfo(type)
  return { id: `p-${rid()}`, type, title, w: info.w, h: info.h, data, updatedAt: new Date().toISOString(), ...extra }
}

// ---------------------------------------------------------------- styles

export function dashVars(d: Pick<Dashboard, 'palette'>): string {
  return paletteOf(d.palette).colors.map((c, i) => `--c${i}:${c}`).join(';')
}

/** The same palette variables as an object, for a React style prop. */
export function dashVarStyle(d: Pick<Dashboard, 'palette'>): Record<string, string> {
  return Object.fromEntries(paletteOf(d.palette).colors.map((c, i) => [`--c${i}`, c]))
}

/** Everything is scoped under .dash so it can sit inside the app or stand alone in an export. */
export const DASH_CSS = `
.dash{--ease:cubic-bezier(.22,1,.36,1);--row:${ROW_PX}px;--gap:${GAP_PX}px;font-family:var(--sans,'Inter Variable','Inter','Segoe UI Variable Text','Segoe UI',system-ui,sans-serif);color:var(--d-text);-webkit-font-smoothing:antialiased;line-height:1.45}
.dash.dk{--d-bg:#0a0e18;--d-bg2:radial-gradient(1200px 600px at 12% -10%,rgba(77,140,255,.16),transparent 60%),radial-gradient(900px 500px at 100% 0,rgba(167,139,250,.12),transparent 55%),#0a0e18;--d-card:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.025));--d-border:rgba(255,255,255,.09);--d-text:#e9edf6;--d-muted:#8e98ad;--d-faint:#5c667b;--d-grid:rgba(255,255,255,.07);--d-shadow:0 10px 30px rgba(0,0,0,.35);--d-pt:#0a0e18;--d-hover:rgba(255,255,255,.06)}
.dash.lt{--d-bg:#f3f5fa;--d-bg2:radial-gradient(1200px 600px at 10% -10%,rgba(77,140,255,.12),transparent 60%),#f3f5fa;--d-card:#fff;--d-border:rgba(20,28,50,.09);--d-text:#141a2b;--d-muted:#667088;--d-faint:#98a1b5;--d-grid:rgba(20,28,50,.08);--d-shadow:0 8px 24px rgba(30,45,90,.08);--d-pt:#fff;--d-hover:rgba(20,28,50,.05)}
.dash{background:var(--d-bg2);min-height:100%}
.dash .dh{padding:34px 34px 8px}
.dash .dh h1{margin:0;font-size:30px;font-weight:700;letter-spacing:-.02em;color:var(--d-text)}
.dash .dh p{margin:6px 0 0;color:var(--d-muted);font-size:14px;max-width:760px}
.dash .dh .stamp{display:inline-block;margin-top:10px;font-size:12px;color:var(--d-faint)}
.dash .banner{margin:14px 34px 0;padding:9px 14px;border-radius:12px;font-size:12.5px;color:#e8b25e;background:rgba(232,178,94,.1);border:1px solid rgba(232,178,94,.28)}
.dash .grid{display:grid;grid-auto-flow:row dense;grid-template-columns:repeat(12,minmax(0,1fr));grid-auto-rows:var(--row);gap:var(--gap);padding:20px 34px 34px}
.dash .card{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;padding:14px 16px 12px;border-radius:18px;background:var(--d-card);border:1px solid var(--d-border);box-shadow:var(--d-shadow);overflow:hidden;animation:dRise .6s var(--ease) both;animation-delay:calc(var(--n,0)*60ms)}
.dash .card .ch{flex:none;min-height:38px;padding-right:2px}
.dash .card h3{margin:0;font-size:13.5px;font-weight:650;letter-spacing:-.005em;color:var(--d-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dash .card .ch p{margin:1px 0 0;font-size:11.5px;color:var(--d-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dash .card .pbody{flex:1;min-height:0;position:relative;container-type:size;overflow:hidden}
.dash .card .pnote{flex:none;margin-top:4px;font-size:10.5px;color:var(--d-faint)}
.dash .chart{display:block;max-width:100%;max-height:100%;overflow:visible}
.dash .chart text{font-family:inherit}
.dash .gl{stroke:var(--d-grid);stroke-width:1;stroke-dasharray:3 4}
.dash .gl.base{stroke-dasharray:none;stroke:var(--d-grid)}
.dash .ax{fill:var(--d-muted);font-size:10.5px}
.dash .ax.cat{font-size:11.5px;fill:var(--d-text);opacity:.85}
.dash .vl{fill:var(--d-muted);font-size:10.5px;font-weight:600}
.dash .lg{fill:var(--d-muted);font-size:11px}
.dash .lg.strong{fill:var(--d-text);font-weight:600}
.dash .dn-total{fill:var(--d-text);font-size:22px;font-weight:700;letter-spacing:-.02em}
.dash .hv{fill:var(--d-text);font-size:10px;font-weight:600}
.dash .mk{cursor:default;transition:opacity .18s,filter .18s,transform .2s var(--ease)}
.dash .chart:has(.mk:hover) .mk:not(:hover){opacity:.5}
.dash .mk:hover{filter:brightness(1.18) drop-shadow(0 4px 10px rgba(0,0,0,.25))}
.dash .mk.sup rect{fill:none;stroke:var(--d-faint);stroke-dasharray:3 3}
.dash .seg{fill:none}
.dash .hc{transition:opacity .18s}
.dash .hc.none{fill:none;stroke:var(--d-grid);stroke-dasharray:3 4}
.dash .ln{fill:none;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.dash .pt{fill:var(--d-pt);stroke-width:2}
.dash .hov .hit{fill:transparent}
.dash .hov .guide{stroke:var(--d-faint);stroke-dasharray:3 3;opacity:0;transition:opacity .15s}
.dash .hov .dot{opacity:0;transition:opacity .15s;stroke:var(--d-pt);stroke-width:2.5}
.dash .hov:hover .guide,.dash .hov:hover .dot{opacity:1}
.dash .kpi{height:100%;display:flex;flex-direction:column;justify-content:center;gap:2px;position:relative;z-index:1}
.dash .card.t-number::before{content:'';position:absolute;right:-46px;bottom:-60px;width:200px;height:200px;border-radius:50%;background:radial-gradient(circle,var(--c0),transparent 68%);opacity:.26;pointer-events:none}
.dash .kpi-v{font-size:clamp(30px,min(17cqw,40cqh),88px);font-weight:750;letter-spacing:-.035em;line-height:1.02;background:linear-gradient(135deg,var(--d-text),var(--c0));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;font-variant-numeric:tabular-nums}
.dash .kpi-l{font-size:13px;color:var(--d-muted)}
.dash .kpi-s{font-size:11.5px;color:var(--d-faint)}
.dash .tbl{height:100%;overflow:auto}
.dash .tbl table{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
.dash .tbl th{position:sticky;top:0;text-align:right;font-weight:600;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--d-muted);padding:6px 8px;background:var(--d-bg);border-bottom:1px solid var(--d-border)}
.dash .tbl th.t,.dash .tbl td.t{text-align:left}
.dash .tbl td{padding:6px 8px;text-align:right;border-bottom:1px solid var(--d-grid);color:var(--d-text);white-space:normal}
.dash .tbl tr:hover td{background:var(--d-hover)}
.dash .tbl.pinned table.df th,.dash .tbl.pinned table.df td{text-align:right}
.dash .tbl.pinned table.df td.t,.dash .tbl.pinned table.df th:first-child{text-align:left}
.dash .pimg{height:100%;display:flex;align-items:center;justify-content:center}
.dash .pimg img{max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;background:#fff}
.dash .note{font-size:13.5px;color:var(--d-text);height:100%;overflow:auto}
.dash .note h4{margin:0 0 4px;font-size:15px}
.dash .note p{margin:0 0 6px;color:var(--d-muted)}
.dash .note ul{margin:0 0 6px;padding-left:18px;color:var(--d-muted)}
.dash .empty{height:100%;display:flex;align-items:center;justify-content:center;text-align:center;color:var(--d-faint);font-size:12.5px;padding:10px}
.dash .foot{padding:0 34px 30px;font-size:11.5px;color:var(--d-faint)}
.dash .grow path{transform-box:fill-box;transform-origin:bottom;animation:dGrow .8s var(--ease) both;animation-delay:calc(var(--i,0)*45ms)}
.dash .growx rect{transform-box:fill-box;transform-origin:left;animation:dGrowX .8s var(--ease) both;animation-delay:calc(var(--i,0)*45ms)}
.dash .draw{stroke-dasharray:1;stroke-dashoffset:1;animation:dDraw 1.3s var(--ease) .1s forwards}
.dash .fade{animation:dFade 1.1s ease .25s both}
.dash .seg{animation:dSeg 1s var(--ease) both;animation-delay:calc(var(--i,0)*90ms)}
.dash .mk.sup,.dash .hc{animation:dFade .8s ease both}
.dash.still *,.dash.still .card{animation:none!important}
.dash .pbody.still *{animation:none!important}
.dash .pbody.still .draw{stroke-dashoffset:0}
.dash.still .draw{stroke-dashoffset:0}
@keyframes dRise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes dGrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes dGrowX{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes dDraw{to{stroke-dashoffset:0}}
@keyframes dFade{from{opacity:0}to{opacity:1}}
@keyframes dSeg{from{stroke-dasharray:0 100}}
.dtip{position:fixed;z-index:99999;pointer-events:none;opacity:0;transform:translateY(4px);transition:opacity .12s,transform .12s;padding:8px 11px;border-radius:10px;background:rgba(14,18,30,.94);border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 30px rgba(0,0,0,.4);color:#eef1f8;font:12px/1.4 'Inter Variable','Inter','Segoe UI',system-ui,sans-serif;backdrop-filter:blur(8px);max-width:260px}
.dtip.on{opacity:1;transform:none}
.dtip b{display:block;font-weight:650;margin-bottom:2px}
.dtip span{display:block;color:#b8c0d4}
@media (max-width:900px){.dash .grid{grid-template-columns:repeat(6,minmax(0,1fr))}.dash .card{grid-column:span 6!important}}
@media print{.dash{background:none}}
`

/** Small script for exported HTML: hover tooltips and counting numbers. Plain JavaScript, no libraries. */
export const EXPORT_SCRIPT = `(function(){
var tip=document.createElement('div');tip.className='dtip';document.body.appendChild(tip);
function show(e){var t=e.target&&e.target.closest?e.target.closest('[data-tip]'):null;if(!t){tip.className='dtip';return}
var p=t.getAttribute('data-tip').split('\\n');tip.textContent='';var b=document.createElement('b');b.textContent=p[0];tip.appendChild(b);
for(var i=1;i<p.length;i++){var s=document.createElement('span');s.textContent=p[i];tip.appendChild(s)}
tip.className='dtip on';var w=tip.offsetWidth,h=tip.offsetHeight,x=e.clientX+14,y=e.clientY+14;
if(x+w>innerWidth-8)x=e.clientX-w-14;if(y+h>innerHeight-8)y=e.clientY-h-14;tip.style.left=Math.max(8,x)+'px';tip.style.top=Math.max(8,y)+'px'}
document.addEventListener('mousemove',show);document.addEventListener('mouseleave',function(){tip.className='dtip'});
function f(v,k){if(k==='int')return Math.round(v).toLocaleString('en-US');if(k==='pct')return v.toFixed(1)+'%';var a=Math.abs(v);
if(a>=1000)return Math.round(v).toLocaleString('en-US');if(a>=100)return v.toFixed(1).replace(/\\.0$/,'');return String(Number(v.toPrecision(3)))}
if(!document.querySelector('.dash.still'))document.querySelectorAll('.kpi-v[data-v]').forEach(function(el){var to=parseFloat(el.getAttribute('data-v')),k=el.getAttribute('data-f'),t0=null;
function step(t){if(t0===null)t0=t;var q=Math.min(1,(t-t0)/900);q=1-Math.pow(1-q,3);el.textContent=f(to*q,k);if(q<1)requestAnimationFrame(step)}requestAnimationFrame(step)})})();`

// ---------------------------------------------------------------- layout maths

/** Pixels a panel's body gets on the nominal export canvas (used to draw charts at the right size). */
export function bodySize(p: Panel, canvas = CANVAS_PX): { w: number; h: number } {
  const colW = (canvas - 2 * 34 - 11 * GAP_PX) / 12
  const w = p.w * colW + (p.w - 1) * GAP_PX - 32
  const h = p.h * ROW_PX + (p.h - 1) * GAP_PX - 14 - 38 - 12
  return { w, h }
}

export function panelNote(p: Panel): string {
  return p.data.kind === 'series' && p.data.note ? p.data.note : ''
}

export function dashboardTitle(d: Dashboard): string {
  return d.title.trim() || 'Untitled dashboard'
}

export function dateLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  } catch {
    return iso.slice(0, 10)
  }
}

/** A complete, self-contained page (no network, no outside files). `still` switches off animation for PDF and PNG. */
export function dashboardHtml(d: Dashboard, opts: { still?: boolean } = {}): string {
  const cards = d.panels
    .map((p, i) => {
      const { w, h } = bodySize(p)
      const note = panelNote(p)
      const head = p.type === 'text' && !p.title ? '' : `<div class="ch"><h3>${esc(p.title)}</h3>${p.subtitle ? `<p>${esc(p.subtitle)}</p>` : ''}</div>`
      return `<section class="card t-${p.type}" style="grid-column:span ${p.w};grid-row:span ${p.h};--n:${i}">${head}<div class="pbody">${panelBody(p, w, h, `x${i}`, true)}</div>${note ? `<div class="pnote">${esc(note)}</div>` : ''}</section>`
    })
    .join('')
  const banner = d.generated ? `<div class="banner">${esc(GENERATED_BANNER)}</div>` : ''
  const when = dateLabel(new Date().toISOString())
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${esc(dashboardTitle(d))}</title>
<style>*{box-sizing:border-box}html,body{margin:0;background:${d.theme === 'dark' ? '#0a0e18' : '#f3f5fa'}}${DASH_CSS}@page{margin:0}</style></head>
<body><div class="dash ${d.theme === 'dark' ? 'dk' : 'lt'}${opts.still ? ' still' : ''}" style="${dashVars(d)};max-width:${CANVAS_PX}px;margin:0 auto">
<header class="dh"><h1>${esc(dashboardTitle(d))}</h1>${d.description ? `<p>${esc(d.description)}</p>` : ''}<span class="stamp">${esc(when)} · ${d.panels.length} panel${d.panels.length === 1 ? '' : 's'}</span></header>${banner}
<main class="grid">${cards}</main>
<div class="foot">Aggregated results only: no individual rows. Groups under 5 are hidden. Made with NeuroTabs Studio.</div></div>
<script>${EXPORT_SCRIPT}</script></body></html>`
}

// ---------------------------------------------------------------- what an export contains

export interface ExportLine {
  title: string
  what: string
  /** Needs the user's eyes before sharing (a figure or table pinned from an analysis). */
  check: boolean
}

export function describePanel(p: Panel): string {
  const d = p.data
  switch (d.kind) {
    case 'number': return d.value === null ? 'One number (hidden: fewer than 5 rows)' : `One number${d.ci ? ' with its 95% interval' : ''}, from ${d.n.toLocaleString()} rows`
    case 'series': {
      const hidden = d.series.some((s) => s.suppressed?.some(Boolean))
      const unit = p.type === 'hist' ? 'range' : 'group'
      return `${typeInfo(p.type).label}: ${d.labels.length} ${unit}${d.labels.length === 1 ? '' : 's'} of counts or averages${hidden ? ', small ones hidden' : ''}`
    }
    case 'heat': return `Heat map: ${d.xLabels.length} by ${d.yLabels.length} cells of counts, cells under 5 hidden`
    case 'table': return `Summary table: ${d.rows.length} row${d.rows.length === 1 ? '' : 's'} of summaries`
    case 'text': return 'Text you wrote'
    case 'image': return 'A figure pinned from an analysis. It can show individual points.'
    case 'html': return 'A table pinned from an analysis. It can show individual rows.'
  }
}

export function exportLines(d: Dashboard): ExportLine[] {
  return d.panels.map((p) => ({ title: p.title || typeInfo(p.type).label, what: describePanel(p), check: p.data.kind === 'image' || p.data.kind === 'html' }))
}

/** True when a panel with this id was computed from a table (so it can be refreshed). */
export const canRefresh = (p: Panel): boolean => Boolean(p.spec && typeInfo(p.type).computed && p.type !== 'text')
