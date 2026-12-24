// Dashboard charts as plain SVG/HTML strings. The same code draws a panel inside the app and
// inside an exported HTML, PDF or PNG, so what you see is what you share. No dependencies.
import type { Panel, PanelData } from './types'

type SeriesData = Extract<PanelData, { kind: 'series' }>
type HeatData = Extract<PanelData, { kind: 'heat' }>

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const tip = (...lines: string[]): string => ` data-tip="${esc(lines.join('\n'))}"`
const clr = (i: number, off: number): string => `var(--c${(((i + off) % 8) + 8) % 8})`
const trunc = (s: string, n: number): string => (s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s)
const textW = (s: string, px = 6.3): number => s.length * px

// ---------------------------------------------------------------- number formats

export function fmtVal(v: number | null | undefined, f: 'int' | 'pct' | 'num' = 'num'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–'
  if (f === 'int') return Math.round(v).toLocaleString('en-US')
  if (f === 'pct') return `${v.toFixed(1)}%`
  const a = Math.abs(v)
  if (a >= 1000) return Math.round(v).toLocaleString('en-US')
  if (a >= 100) return v.toFixed(1).replace(/\.0$/, '')
  return String(Number(v.toPrecision(3)))
}

function fmtAxis(v: number, f: 'int' | 'pct' | 'num' = 'num'): string {
  const a = Math.abs(v)
  let s: string
  if (a >= 1e6) s = `${Number((v / 1e6).toPrecision(3))}M`
  else if (a >= 1e4) s = `${Number((v / 1e3).toPrecision(3))}k`
  else s = String(Number(v.toPrecision(3)))
  return f === 'pct' ? `${s}%` : s
}

function niceScale(min: number, max: number, n = 4): { min: number; max: number; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] }
  if (max === min) max = min + 1
  const step0 = (max - min) / n
  const mag = Math.pow(10, Math.floor(Math.log10(step0)))
  const norm = step0 / mag
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag
  const lo = Math.floor(min / step + 1e-9) * step
  const hi = Math.ceil(max / step - 1e-9) * step
  const ticks: number[] = []
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.abs(t) < step * 1e-9 ? 0 : t)
  return { min: lo, max: hi, ticks }
}

/** Smooth line through points that never overshoots between them. */
function monotone(p: [number, number][]): string {
  const n = p.length
  if (n === 0) return ''
  if (n === 1) return `M${p[0][0]},${p[0][1]}`
  if (n === 2) return `M${p[0][0]},${p[0][1]}L${p[1][0]},${p[1][1]}`
  const dx: number[] = [], m: number[] = [], t: number[] = new Array(n).fill(0)
  for (let i = 0; i < n - 1; i++) {
    dx[i] = p[i + 1][0] - p[i][0]
    m[i] = (p[i + 1][1] - p[i][1]) / (dx[i] || 1)
  }
  t[0] = m[0]
  t[n - 1] = m[n - 2]
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i] }
  }
  let d = `M${p[0][0]},${p[0][1]}`
  for (let i = 0; i < n - 1; i++) {
    d += `C${p[i][0] + dx[i] / 3},${p[i][1] + (t[i] * dx[i]) / 3} ${p[i + 1][0] - dx[i] / 3},${p[i + 1][1] - (t[i + 1] * dx[i]) / 3} ${p[i + 1][0]},${p[i + 1][1]}`
  }
  return d
}

function svgOpen(w: number, h: number, fluid: boolean, extra = ''): string {
  const size = fluid ? 'width="100%"' : `width="${w}" height="${h}"`
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" ${size} role="img" ${extra}>`
}

function grad(id: string, i: number, off: number, top = 1, bottom = 0.5): string {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${clr(i, off)};stop-opacity:${top}"/><stop offset="1" style="stop-color:${clr(i, off)};stop-opacity:${bottom}"/></linearGradient>`
}

function legend(d: SeriesData, off: number, x: number, y: number, maxW: number): string {
  let cx = x
  let out = `<g class="legend" transform="translate(0,${y})">`
  d.series.forEach((s, i) => {
    const label = trunc(s.name, 18)
    const wEntry = 22 + textW(label, 6.4)
    if (cx + wEntry > x + maxW) return
    out += `<g transform="translate(${cx},0)"><rect width="10" height="10" rx="3" y="-9" style="fill:${clr(i, off)}"/><text x="15" y="0" class="lg">${esc(label)}</text></g>`
    cx += wEntry + 8
  })
  return out + '</g>'
}

const empty = (msg: string): string => `<div class="empty">${esc(msg)}</div>`

// ---------------------------------------------------------------- vertical bars and histograms

function barPath(x: number, y0: number, w: number, y: number, r: number): string {
  const up = y <= y0
  const hgt = Math.abs(y0 - y)
  const rr = Math.max(0, Math.min(r, w / 2, hgt))
  if (!up || rr === 0) return `M${x},${Math.min(y, y0)}h${w}v${hgt}h${-w}Z`
  return `M${x},${y0}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y0}Z`
}

function barsV(d: SeriesData, w: number, h: number, uid: string, off: number, hist: boolean): string {
  const S = d.series.length
  const N = d.labels.length
  const vals = d.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const sc = niceScale(Math.min(0, ...(vals.length ? vals : [0])), Math.max(0, ...(vals.length ? vals : [1])), h < 210 ? 3 : 4)
  const tickLabels = sc.ticks.map((t) => fmtAxis(t, d.format))
  const l = Math.max(28, Math.max(...tickLabels.map((s) => s.length)) * 6.4 + 12)
  const r = 10
  const t = S > 1 ? 30 : 12
  const iw = w - l - r
  const band = iw / N
  const maxLab = Math.max(...d.labels.map((s) => s.length), 1)
  const rotate = !hist && textW('x'.repeat(Math.min(maxLab, 9))) > band - 4
  const b = hist ? 30 : rotate ? Math.min(74, 16 + Math.min(maxLab, 12) * 4.6) : 26
  const ih = h - t - b
  const y = (v: number): number => t + ih * (1 - (v - sc.min) / (sc.max - sc.min))
  const y0 = y(0)
  let o = svgOpen(w, h, false)
  o += '<defs>' + d.series.map((_, i) => grad(`g${uid}${i}`, i, off)).join('') + '</defs>'
  sc.ticks.forEach((tk, i) => {
    o += `<line class="gl${tk === 0 ? ' base' : ''}" x1="${l}" x2="${w - r}" y1="${y(tk)}" y2="${y(tk)}"/><text class="ax" x="${l - 8}" y="${y(tk) + 3.5}" text-anchor="end">${esc(tickLabels[i])}</text>`
  })
  if (S > 1) o += legend(d, off, l, 16, iw)
  const gap = hist ? 1.5 : Math.max(4, band * 0.22)
  const group = band - gap
  const bw = group / S
  const labelsOnBars = S === 1 && N <= 10 && bw >= 22
  for (let si = 0; si < S; si++) {
    const s = d.series[si]
    for (let i = 0; i < N; i++) {
      const v = s.values[i]
      const x = l + i * band + gap / 2 + si * bw + (S > 1 ? 1 : 0)
      const wbar = Math.max(2, bw - (S > 1 ? 2 : 0))
      const title = d.labels[i]
      if (v === null) {
        if (s.suppressed?.[i]) {
          o += `<g class="mk sup"${tip(title, `${s.name}: <5 rows (hidden)`)}><rect x="${x}" y="${y0 - 16}" width="${wbar}" height="16" rx="4"/><text x="${x + wbar / 2}" y="${y0 - 21}" text-anchor="middle" class="vl">&lt;5</text></g>`
        }
        continue
      }
      const yy = y(v)
      o += `<g class="mk grow" style="--i:${i + si}"${tip(title, `${S > 1 || s.name !== 'Rows' ? s.name + ': ' : ''}${fmtVal(v, d.format)}${s.name === 'Rows' ? ' rows' : ''}`)}><path d="${barPath(x, y0, wbar, yy, hist ? 3 : Math.min(7, wbar / 2.4))}" fill="url(#g${uid}${si})"/></g>`
      if (labelsOnBars) o += `<text class="vl" x="${x + wbar / 2}" y="${yy - 6}" text-anchor="middle">${esc(fmtAxis(v, d.format))}</text>`
    }
  }
  // x axis
  if (hist && d.edges && d.edges.length === N + 1) {
    const ticks = Math.min(6, N + 1)
    for (let k = 0; k < ticks; k++) {
      const idx = Math.round((k * N) / (ticks - 1))
      const px = l + (idx / N) * iw
      o += `<text class="ax" x="${px}" y="${h - 10}" text-anchor="middle">${esc(fmtAxis(d.edges[idx]))}</text>`
    }
  } else {
    const every = rotate ? Math.max(1, Math.ceil(N / 18)) : Math.max(1, Math.ceil((Math.min(maxLab, 14) * 6.3 + 4) / band))
    d.labels.forEach((lab, i) => {
      if (i % every) return
      const px = l + i * band + band / 2
      if (rotate) o += `<text class="ax" transform="translate(${px + 3},${t + ih + 12}) rotate(-38)" text-anchor="end">${esc(trunc(lab, 14))}</text>`
      else o += `<text class="ax" x="${px}" y="${h - 8}" text-anchor="middle">${esc(trunc(lab, Math.max(4, Math.floor(band / 6.2))))}</text>`
    })
  }
  return o + '</svg>'
}

// ---------------------------------------------------------------- horizontal bars

function barsH(d: SeriesData, w: number, h: number, uid: string, off: number): string {
  const S = d.series.length
  const N = d.labels.length
  const vals = d.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const sc = niceScale(0, Math.max(0, ...(vals.length ? vals : [1])), 3)
  const l = Math.min(w * 0.4, Math.max(...d.labels.map((s) => Math.min(s.length, 22)), 2) * 6.3 + 14)
  const r = 54
  const t = S > 1 ? 30 : 6
  const b = 22
  const iw = w - l - r
  const ih = h - t - b
  const band = ih / N
  const bh = Math.max(4, Math.min(24, (band * 0.62) / S))
  const x = (v: number): number => l + (iw * (v - sc.min)) / (sc.max - sc.min)
  let o = svgOpen(w, h, false)
  o += '<defs>' + d.series.map((_, i) => grad(`g${uid}${i}`, i, off).replace('x2="0" y2="1"', 'x2="1" y2="0"').replace('stop-opacity:1', 'stop-opacity:0.6').replace('stop-opacity:0.5', 'stop-opacity:1')).join('') + '</defs>'
  sc.ticks.forEach((tk) => {
    o += `<line class="gl${tk === 0 ? ' base' : ''}" x1="${x(tk)}" x2="${x(tk)}" y1="${t}" y2="${t + ih}"/><text class="ax" x="${x(tk)}" y="${h - 6}" text-anchor="middle">${esc(fmtAxis(tk, d.format))}</text>`
  })
  if (S > 1) o += legend(d, off, l, 16, iw)
  for (let i = 0; i < N; i++) {
    const cy = t + i * band + band / 2
    o += `<text class="ax cat" x="${l - 10}" y="${cy + 3.5}" text-anchor="end">${esc(trunc(d.labels[i], 24))}</text>`
    for (let si = 0; si < S; si++) {
      const s = d.series[si]
      const v = s.values[i]
      const by = cy - (bh * S) / 2 + si * bh
      if (v === null) {
        if (s.suppressed?.[i]) o += `<g class="mk sup"${tip(d.labels[i], `${s.name}: <5 rows (hidden)`)}><rect x="${l}" y="${by}" width="30" height="${bh - 2}" rx="4"/><text x="${l + 36}" y="${by + bh / 2 + 3}" class="vl">&lt;5</text></g>`
        continue
      }
      const bw = Math.max(3, x(v) - l)
      o += `<g class="mk growx" style="--i:${i + si}"${tip(d.labels[i], `${S > 1 || s.name !== 'Rows' ? s.name + ': ' : ''}${fmtVal(v, d.format)}${s.name === 'Rows' ? ' rows' : ''}`)}><rect x="${l}" y="${by}" width="${bw}" height="${bh - 2}" rx="${Math.min(6, (bh - 2) / 2)}" fill="url(#g${uid}${si})"/></g>`
      if (S === 1 || bh >= 12) o += `<text class="vl" x="${l + bw + 7}" y="${by + (bh - 2) / 2 + 3.5}">${esc(fmtAxis(v, d.format))}</text>`
    }
  }
  return o + '</svg>'
}

// ---------------------------------------------------------------- lines and areas

function lines(d: SeriesData, w: number, h: number, uid: string, off: number, area: boolean): string {
  const S = d.series.length
  const N = d.labels.length
  const vals = d.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const zero = area || d.format === 'int' || d.yTitle?.startsWith('Total') === true
  let lo = Math.min(...(vals.length ? vals : [0]))
  let hi = Math.max(...(vals.length ? vals : [1]))
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi) } else { const pad = (hi - lo || Math.abs(hi) || 1) * 0.12; lo -= pad; hi += pad }
  const sc = niceScale(lo, hi, h < 210 ? 3 : 4)
  const tickLabels = sc.ticks.map((tk) => fmtAxis(tk, d.format))
  const l = Math.max(28, Math.max(...tickLabels.map((s) => s.length)) * 6.4 + 12)
  const r = 14
  const t = S > 1 ? 30 : 12
  const b = 26
  const iw = w - l - r
  const ih = h - t - b
  const px = (i: number): number => (N === 1 ? l + iw / 2 : l + 8 + (i * (iw - 16)) / (N - 1))
  const py = (v: number): number => t + ih * (1 - (v - sc.min) / (sc.max - sc.min))
  const base = py(Math.max(sc.min, Math.min(0, sc.max)))
  let o = svgOpen(w, h, false)
  o += '<defs>' + d.series.map((_, i) => grad(`g${uid}${i}`, i, off, area ? 0.42 : 0.22, 0)).join('') + '</defs>'
  sc.ticks.forEach((tk, i) => {
    o += `<line class="gl${tk === 0 ? ' base' : ''}" x1="${l}" x2="${w - r}" y1="${py(tk)}" y2="${py(tk)}"/><text class="ax" x="${l - 8}" y="${py(tk) + 3.5}" text-anchor="end">${esc(tickLabels[i])}</text>`
  })
  if (S > 1) o += legend(d, off, l, 16, iw)
  d.series.forEach((s, si) => {
    // split into runs so a hidden value leaves a gap
    const runs: [number, number][][] = []
    let run: [number, number][] = []
    s.values.forEach((v, i) => {
      if (v === null) { if (run.length) runs.push(run); run = [] } else run.push([px(i), py(v)])
    })
    if (run.length) runs.push(run)
    runs.forEach((pts) => {
      const path = monotone(pts)
      if (pts.length > 1) {
        o += `<path class="area fade" d="${path}L${pts[pts.length - 1][0]},${base}L${pts[0][0]},${base}Z" fill="url(#g${uid}${si})"/>`
      }
      o += `<path class="ln draw" pathLength="1" d="${path}" style="stroke:${clr(si, off)}"/>`
    })
    if (N <= 30) {
      s.values.forEach((v, i) => {
        if (v !== null) o += `<circle class="pt" cx="${px(i)}" cy="${py(v)}" r="2.8" style="stroke:${clr(si, off)}"/>`
      })
    }
  })
  // hover columns: one per x, showing every series
  const colW = N === 1 ? iw : (iw - 16) / (N - 1)
  for (let i = 0; i < N; i++) {
    const rows = d.series.map((s) => `${S > 1 ? s.name + ': ' : ''}${s.values[i] === null ? '<5 rows (hidden)' : fmtVal(s.values[i], d.format)}`)
    o += `<g class="hov"><rect class="hit" x="${px(i) - colW / 2}" y="${t}" width="${colW}" height="${ih}"${tip(d.labels[i], ...rows)}/><line class="guide" x1="${px(i)}" x2="${px(i)}" y1="${t}" y2="${t + ih}"/>`
    d.series.forEach((s, si) => {
      const v = s.values[i]
      if (v !== null) o += `<circle class="dot" cx="${px(i)}" cy="${py(v)}" r="5" style="fill:${clr(si, off)}"/>`
    })
    o += '</g>'
  }
  const every = Math.max(1, Math.ceil((Math.min(Math.max(...d.labels.map((x) => x.length), 1), 12) * 6.3 + 14) * N / Math.max(1, iw)))
  d.labels.forEach((lab, i) => {
    if (i % every === 0) o += `<text class="ax" x="${px(i)}" y="${h - 8}" text-anchor="middle">${esc(trunc(lab, 12))}</text>`
  })
  return o + '</svg>'
}

// ---------------------------------------------------------------- donut

function donut(d: SeriesData, w: number, h: number, off: number): string {
  const s = d.series[0]
  const N = d.labels.length
  const shown = s.values.map((v, i) => ({ v, i })).filter((e) => e.v !== null && (e.v as number) > 0)
  const total = shown.reduce((a, e) => a + (e.v as number), 0)
  const side = w >= 300
  const legendH = side ? 0 : Math.min(N, 4) * 17 + 6
  const size = Math.max(60, Math.min(side ? Math.min(h - 10, w * 0.42) : Math.min(w - 20, h - legendH - 6), 260))
  const cx = side ? 10 + size / 2 : w / 2
  const cy = side ? h / 2 : size / 2 + 4
  const stroke = size * 0.17
  const rad = size / 2 - stroke / 2 - 2
  let o = svgOpen(w, h, false)
  if (!total) return empty('Nothing to show: every group has fewer than 5 rows.')
  let acc = 0
  shown.forEach((e, k) => {
    const frac = ((e.v as number) / total) * 100
    const gapLen = shown.length > 1 ? 0.7 : 0
    o += `<circle class="seg mk" pathLength="100" cx="${cx}" cy="${cy}" r="${rad}" fill="none" stroke-width="${stroke}" style="stroke:${clr(e.i, off)};--len:${Math.max(0.1, frac - gapLen)};--rest:${100 - Math.max(0.1, frac - gapLen)};--i:${k};stroke-dasharray:${Math.max(0.1, frac - gapLen)} ${100 - Math.max(0.1, frac - gapLen)};stroke-dashoffset:${-acc}"${tip(d.labels[e.i], `${fmtVal(e.v as number, d.format)} (${frac.toFixed(1)}%)`)} transform="rotate(-90 ${cx} ${cy})"/>`
    acc += frac
  })
  o += `<text class="dn-total" x="${cx}" y="${cy + 2}" text-anchor="middle">${esc(fmtAxis(total, d.format))}</text><text class="ax" x="${cx}" y="${cy + 20}" text-anchor="middle">total</text>`
  const rowH = 20
  const lx = side ? cx + size / 2 + 22 : 12
  let ly = side ? Math.max(14, h / 2 - (Math.min(N, Math.floor((h - 10) / rowH)) * rowH) / 2 + 12) : size + 22
  const maxRows = side ? Math.floor((h - 10) / rowH) : Math.floor((h - size - 12) / 17)
  d.labels.slice(0, Math.max(1, maxRows)).forEach((lab, i) => {
    const v = s.values[i]
    o += `<g class="lgrow"><rect x="${lx}" y="${ly - 9}" width="10" height="10" rx="3" style="fill:${clr(i, off)}"/><text class="lg" x="${lx + 16}" y="${ly}">${esc(trunc(lab, side ? Math.max(6, Math.floor((w - lx - 84) / 6.2)) : 22))}</text>`
    o += `<text class="lg strong" x="${w - 10}" y="${ly}" text-anchor="end">${v === null ? '&lt;5' : esc(`${fmtAxis(v, d.format)} · ${((v / total) * 100).toFixed(0)}%`)}</text></g>`
    ly += side ? rowH : 17
  })
  return o + '</svg>'
}

// ---------------------------------------------------------------- heat map

function heat(d: HeatData, w: number, h: number, off: number): string {
  const nx = d.xLabels.length
  const ny = d.yLabels.length
  const all = d.values.flat().filter((v): v is number => v !== null)
  const max = Math.max(...(all.length ? all : [1]))
  const l = Math.min(w * 0.3, Math.max(...d.yLabels.map((s) => Math.min(s.length, 14)), 2) * 6.2 + 12)
  const r = 8
  const t = 8
  const rotate = textW('x'.repeat(Math.min(Math.max(...d.xLabels.map((s) => s.length), 1), 9))) > (w - l - r) / nx - 2
  const b = rotate ? 54 : 26
  const cw = (w - l - r) / nx
  const ch = (h - t - b) / ny
  let o = svgOpen(w, h, false)
  for (let yi = 0; yi < ny; yi++) {
    const row = ny - 1 - yi // highest values on top
    o += `<text class="ax" x="${l - 8}" y="${t + yi * ch + ch / 2 + 3.5}" text-anchor="end">${esc(trunc(d.yLabels[row], 14))}</text>`
    for (let xi = 0; xi < nx; xi++) {
      const v = d.values[row][xi]
      const cx = l + xi * cw
      const cy = t + yi * ch
      const title = `${d.xTitle ?? 'x'}: ${d.xLabels[xi]}`
      const sub = `${d.yTitle ?? 'y'}: ${d.yLabels[row]}`
      if (v === null) {
        o += `<rect class="hc none" x="${cx + 1}" y="${cy + 1}" width="${Math.max(1, cw - 2)}" height="${Math.max(1, ch - 2)}" rx="4"${tip(title, sub, 'Fewer than 5 rows (hidden)')}/>`
      } else {
        const a = 0.14 + 0.86 * (v / max)
        o += `<g class="mk" style="--i:${(xi + yi) % 12}"${tip(title, sub, `${fmtVal(v, 'int')} rows`)}><rect class="hc" x="${cx + 1}" y="${cy + 1}" width="${Math.max(1, cw - 2)}" height="${Math.max(1, ch - 2)}" rx="4" style="fill:${clr(0, off)};fill-opacity:${a.toFixed(3)}"/>`
        if (cw > 30 && ch > 18) o += `<text class="hv" x="${cx + cw / 2}" y="${cy + ch / 2 + 3.5}" text-anchor="middle" style="opacity:${a > 0.55 ? 1 : 0.7}">${esc(fmtAxis(v, 'int'))}</text>`
        o += '</g>'
      }
    }
  }
  const every = Math.max(1, Math.ceil(nx / Math.max(2, Math.floor((w - l - r) / 56))))
  d.xLabels.forEach((lab, i) => {
    if (i % every) return
    const px = l + i * cw + cw / 2
    if (rotate) o += `<text class="ax" transform="translate(${px + 3},${t + ny * ch + 12}) rotate(-38)" text-anchor="end">${esc(trunc(lab, 14))}</text>`
    else o += `<text class="ax" x="${px}" y="${h - 8}" text-anchor="middle">${esc(trunc(lab, Math.max(4, Math.floor(cw / 6.2))))}</text>`
  })
  return o + '</svg>'
}

// ---------------------------------------------------------------- html panels

function kpi(d: Extract<PanelData, { kind: 'number' }>): string {
  const shown = d.value === null ? '&lt;5' : esc(fmtVal(d.value, d.format))
  const attrs = d.value === null ? '' : ` data-v="${d.value}" data-f="${d.format}"`
  const ci = d.ci ? `<div class="kpi-s">95% CI ${esc(fmtVal(d.ci[0], d.format))} to ${esc(fmtVal(d.ci[1], d.format))}</div>` : ''
  const note = d.suppressed ? '<div class="kpi-s">Fewer than 5 rows, so the value is hidden.</div>' : ''
  return `<div class="kpi"><div class="kpi-v"${attrs}>${shown}</div><div class="kpi-l">${esc(d.label)}</div>${ci}${note}</div>`
}

function table(d: Extract<PanelData, { kind: 'table' }>): string {
  const textCol = d.columns.map((_, i) => d.rows.some((r) => typeof r[i] === 'string' && r[i] !== '<5' && !/^[-+\d.,%\s]+$/.test(String(r[i]))))
  const head = d.columns.map((c, i) => `<th${textCol[i] ? ' class="t"' : ''}>${esc(c)}</th>`).join('')
  const rows = d.rows
    .map((r) => '<tr>' + r.map((c, i) => `<td${textCol[i] ? ' class="t"' : ''}>${c === null ? '–' : esc(typeof c === 'number' ? fmtVal(c, Number.isInteger(c) ? 'int' : 'num') : c)}</td>`).join('') + '</tr>')
    .join('')
  return `<div class="tbl"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`
}

function mini(text: string): string {
  const lines = text.split(/\r?\n/)
  let out = ''
  let list = false
  const close = (): void => { if (list) { out += '</ul>'; list = false } }
  const inline = (s: string): string => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>')
  for (const raw of lines) {
    const ln = raw.trimEnd()
    if (/^[-*] /.test(ln)) { if (!list) { out += '<ul>'; list = true } out += `<li>${inline(ln.slice(2))}</li>`; continue }
    close()
    if (/^#{1,3} /.test(ln)) out += `<h4>${inline(ln.replace(/^#+ /, ''))}</h4>`
    else if (ln.trim()) out += `<p>${inline(ln)}</p>`
  }
  close()
  return `<div class="note">${out}</div>`
}

/** Remove anything that could run script from a pinned HTML table. */
export function cleanHtml(html: string): string {
  return html
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)[\s\S]*?(<\/\s*\1\s*>|$)/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '')
}

/** The inside of one panel: an SVG chart, a number, a table or a note. w and h are the pixels it may use. */
export function panelBody(p: Panel, w: number, h: number, uid: string, fluid = false): string {
  const d = p.data
  const off = p.color ?? 0
  w = Math.max(120, Math.round(w))
  h = Math.max(70, Math.round(h))
  const fix = (svg: string): string => (fluid ? svg.replace(/width="\d+" height="\d+"/, 'width="100%"') : svg)
  switch (d.kind) {
    case 'number':
      return kpi(d)
    case 'text':
      return mini(d.text)
    case 'image':
      return `<div class="pimg"><img alt="${esc(p.title)}" src="data:image/png;base64,${esc(d.data)}"/></div>`
    case 'html':
      return `<div class="tbl pinned">${cleanHtml(d.html)}</div>`
    case 'table':
      return table(d)
    case 'heat':
      if (!d.xLabels.length || !d.yLabels.length) return empty('No data')
      return fix(heat(d, w, h, off))
    case 'series': {
      if (!d.labels.length || !d.series.length) return empty('No data')
      if (p.type === 'donut') return fix(donut(d, w, h, off))
      if (p.type === 'hbar') return fix(barsH(d, w, h, uid, off))
      if (p.type === 'line') return fix(lines(d, w, h, uid, off, false))
      if (p.type === 'area') return fix(lines(d, w, h, uid, off, true))
      return fix(barsV(d, w, h, uid, off, p.type === 'hist'))
    }
  }
}
