import { execFile } from 'child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { basename, extname, join } from 'path'
import { MAX_DOWNLOAD_BYTES, SOURCE_LABEL, type FinderDetail, type FinderDownload, type FinderResult, type FinderSearch, type FinderSource, type SavedDataset } from '../shared/finder'
import { topicOf } from '../shared/finderTopics'
import { audit } from './audit'
import { CATALOG, catalogResult } from './finderCatalog'
import { dataDir, loadSettings } from './store'

/**
 * Searches public dataset sources and downloads a table file the user chose. Only the search words
 * leave the computer. Download addresses come from the source's own answer, kept here: the window
 * only names a result and a file.
 */

const HOSTS = ['openml.org', 'archive.ics.uci.edu', 'huggingface.co', 'hf.co', 'zenodo.org']
const TABLE_FILE = /\.(csv|tsv|parquet|pq|xlsx)$/i
const SENSITIVE = /patient|health|clinical|medical|disease|diabet|cancer|tumou?r|hospital|heart|cardio|kidney|liver|genom|gene\b|mortality|survival|covid|mental|person|census|income|credit/i
const STOP = new Set('a an and or the of for with in on to from about i me my need want find get some any data dataset datasets table tables that which has have like'.split(' '))

const words = (q: string): string[] => [...new Set(q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)))]
/** How many of the words appear. Whole words only (or a word's start, for longer ones): "age" is not in "image". */
const score = (ws: string[], text: string): number => {
  const tokens = text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  return ws.reduce((n, w) => n + (tokens.some((t) => t === w || (w.length >= 4 && t.startsWith(w))) ? 1 : 0), 0)
}
const clip = (s: unknown, n = 220): string => {
  const t = String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[#*_`>\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t
}

function allowed(url: string): URL {
  const u = new URL(url)
  if (u.protocol !== 'https:' || !HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) throw new Error(`That address is not one of the finder's sources: ${u.hostname}`)
  return u
}

function assertOnline(): void {
  if (loadSettings().privacyMode === 'strict') throw new Error('Strict privacy mode is on, so the finder does not use the internet. Switch to Standard in Settings, Privacy.')
}

async function get(url: string, ms = 25000): Promise<any> {
  const r = await fetch(allowed(url), { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'NeuroTabs-Studio', Accept: 'application/json' } })
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`)
  return r.json()
}

/** Download addresses of the files of results that were opened. */
const fileUrls = new Map<string, Map<string, string>>()
const details = new Map<string, FinderDetail>()

// ---------------------------------------------------------------- search

let openmlList: Promise<{ did: number; name: string; rows?: number; cols?: number }[]> | null = null
let uciList: Promise<{ id: number; name: string }[]> | null = null

async function searchOpenml(ws: string[]): Promise<FinderResult[]> {
  openmlList ??= get('https://www.openml.org/api/v1/json/data/list/status/active/limit/10000', 60000).then((j) =>
    j.data.dataset.map((d: any) => {
      const q = (n: string): number | undefined => {
        const v = d.quality?.find((x: any) => x.name === n)?.value
        return v === undefined ? undefined : Math.round(Number(v))
      }
      return { did: d.did, name: d.name, rows: q('NumberOfInstances'), cols: q('NumberOfFeatures') }
    })
  )
  const list = await openmlList.catch((e) => {
    openmlList = null
    throw e
  })
  const seen = new Set<string>()
  return list
    .map((d) => ({ d, s: score(ws, d.name) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.d.name.length - b.d.name.length || a.d.did - b.d.did)
    .filter(({ d }) => {
      // OpenML holds numbered copies (diabetes_0, diabetes_1, ...): keep the first.
      const k = d.name.toLowerCase().replace(/[_-]?\d+$/, '')
      return !seen.has(k) && !!seen.add(k)
    })
    .slice(0, 8)
    .map(({ d }) => ({ key: `openml:${d.did}`, source: 'openml' as const, title: d.name, summary: '', link: `https://www.openml.org/search?type=data&id=${d.did}`, trust: 'Shared on OpenML', topic: topicOf(d.name), rows: d.rows, cols: d.cols, sensitive: SENSITIVE.test(d.name), access: 'download' as const }))
}

async function searchUci(ws: string[]): Promise<FinderResult[]> {
  uciList ??= get('https://archive.ics.uci.edu/api/datasets/list').then((j) => j.data)
  const list = await uciList.catch((e) => {
    uciList = null
    throw e
  })
  return list
    .map((d) => ({ d, s: score(ws, d.name) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.d.name.length - b.d.name.length)
    .slice(0, 8)
    .map(({ d }) => ({ key: `uci:${d.id}`, source: 'uci' as const, title: d.name, summary: '', link: `https://archive.ics.uci.edu/dataset/${d.id}`, trust: 'Research repository', topic: topicOf(d.name), sensitive: SENSITIVE.test(d.name), access: 'download' as const }))
}

async function searchHf(ws: string[]): Promise<FinderResult[]> {
  const ask = (q: string): Promise<any[]> => get(`https://huggingface.co/api/datasets?search=${encodeURIComponent(q)}&filter=modality:tabular&sort=downloads&direction=-1&limit=10&full=true`)
  let found = await ask(ws.join(' '))
  if (found.length < 3 && ws.length > 1) found = found.concat(...(await Promise.all(ws.slice(0, 3).map(ask))))
  const seen = new Set<string>()
  return found
    .filter((d) => !d.private && !d.disabled && !seen.has(d.id) && !!seen.add(d.id))
    .map((d) => ({ d, s: score(ws, `${d.id} ${d.description ?? ''} ${(d.tags ?? []).join(' ')}`) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 8)
    .map(({ d }) => ({
      key: `hf:${d.id}`,
      source: 'hf' as const,
      title: d.id,
      summary: clip(d.description),
      link: `https://huggingface.co/datasets/${d.id}`,
      trust: 'Community upload, unchecked',
      topic: topicOf(d.id, `${d.description ?? ''} ${(d.tags ?? []).join(' ')}`),
      licence: [d.cardData?.license].flat().filter(Boolean).join(', ') || undefined,
      sensitive: SENSITIVE.test(`${d.id} ${d.description ?? ''}`),
      access: d.gated ? ('link' as const) : ('download' as const),
      how: d.gated ? 'Gated: accept the terms on Hugging Face.' : undefined
    }))
}

const zenodoResult = (h: any): FinderResult => {
  const tables = (h.files ?? []).filter((f: any) => TABLE_FILE.test(f.key))
  return {
    key: `zenodo:${h.id}`,
    source: 'zenodo',
    title: clip(h.metadata.title, 120),
    summary: clip(h.metadata.description),
    link: `https://zenodo.org/records/${h.id}`,
    trust: h.metadata.related_identifiers?.some((r: any) => r.relation === 'isSupplementTo') ? 'Linked to a paper' : 'Research upload',
    topic: topicOf(h.metadata.title, clip(h.metadata.description, 900)),
    licence: h.metadata.license?.id,
    sensitive: SENSITIVE.test(`${h.metadata.title} ${h.metadata.description ?? ''}`),
    access: tables.length ? 'download' : 'link',
    how: tables.length ? undefined : 'No table file the app can open (often a zip). Get it from the page.'
  }
}

async function searchZenodo(ws: string[]): Promise<FinderResult[]> {
  const q = `${ws.map((w) => `+${w}`).join(' ')} +access_right:open`
  const j = await get(`https://zenodo.org/api/records?q=${encodeURIComponent(q)}&type=dataset&size=8`)
  return j.hits.hits.map(zenodoResult)
}

export async function searchDatasets(query: string, onSource?: (source: FinderSource, results: FinderResult[], ok: boolean) => void): Promise<FinderSearch> {
  assertOnline()
  const q = query.slice(0, 200)
  const ws = words(q)
  if (!ws.length) return { results: CATALOG.map(catalogResult), failed: [] }
  const mine = CATALOG.map((e) => ({ e, s: score(ws, `${e.title} ${e.keywords}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => catalogResult(x.e))
  audit({ kind: 'dataset-search', detail: { words: ws, sources: ['openml', 'uci', 'hf', 'zenodo'] } })
  const sources = [
    ['openml', searchOpenml],
    ['uci', searchUci],
    ['hf', searchHf],
    ['zenodo', searchZenodo]
  ] as const
  onSource?.('curated', mine, true)
  // Each source is reported as soon as it answers, so a slow one does not hold up the rest.
  const settled = await Promise.allSettled(
    sources.map(([name, fn]) =>
      fn(ws).then(
        (found) => (onSource?.(name, found, true), found),
        (e) => {
          onSource?.(name, [], false)
          throw e
        }
      )
    )
  )
  const failed: string[] = []
  const lists = settled.map((r, i) => {
    if (r.status === 'fulfilled') return r.value
    failed.push(SOURCE_LABEL[sources[i][0]])
    return []
  })
  // One from each source in turn, so no source fills the top of the list.
  const mixed: FinderResult[] = []
  for (let i = 0; i < 10; i++) for (const l of lists) if (l[i]) mixed.push(l[i])
  const seen = new Set(mine.map((r) => r.key))
  return { results: [...mine, ...mixed.filter((r) => !seen.has(r.key))], failed }
}

// ---------------------------------------------------------------- details

function keep(d: FinderDetail, urls: [string, string][]): FinderDetail {
  fileUrls.set(d.key, new Map(urls))
  details.set(d.key, d)
  return d
}

export async function datasetDetails(key: string): Promise<FinderDetail> {
  assertOnline()
  const known = details.get(key)
  if (known) return known
  const at = key.indexOf(':')
  const source = key.slice(0, at)
  const id = key.slice(at + 1)
  const curated = CATALOG.find((e) => e.ref === key)
  if ((source === 'openml' || source === 'uci' || source === 'zenodo') && !/^\d+$/.test(id)) throw new Error('Unknown dataset')
  if (source === 'hf' && !/^[\w.-]+(\/[\w.-]+)?$/.test(id)) throw new Error('Unknown dataset')

  if (source === 'openml') {
    const d = (await get(`https://www.openml.org/api/v1/json/data/${id}`)).data_set_description
    const feats = await get(`https://www.openml.org/api/v1/json/data/features/${id}`).catch(() => null)
    const q = await get(`https://www.openml.org/api/v1/json/data/qualities/${id}`).catch(() => null)
    const num = (n: string): number | undefined => {
      const v = q?.data_qualities?.quality?.find((x: any) => x.name === n)?.value
      return typeof v === 'string' ? Math.round(Number(v)) : undefined
    }
    const url: string | undefined = d.parquet_url?.replace(/^http:/, 'https:')
    const name = `${String(d.name).replace(/[^\w-]+/g, '_')}.parquet`
    return keep(
      {
        key,
        source,
        title: curated?.title ?? d.name,
        summary: clip(d.description, 900),
        link: `https://www.openml.org/search?type=data&id=${id}`,
        trust: 'Shared on OpenML',
        topic: topicOf(curated?.title ?? d.name, `${curated?.keywords ?? ''} ${clip(d.description, 900)}`),
        licence: d.licence && !/^unknown$/i.test(d.licence) ? d.licence : undefined,
        rows: num('NumberOfInstances'),
        cols: num('NumberOfFeatures'),
        sensitive: curated?.sensitive ?? SENSITIVE.test(`${d.name} ${d.description ?? ''}`),
        access: url ? 'download' : 'link',
        how: url ? undefined : 'OpenML has no file the app can open for this one.',
        columns: (feats?.data_features?.feature ?? []).slice(0, 200).map((f: any) => ({ name: f.name, type: f.data_type })),
        target: d.default_target_attribute || undefined,
        files: url ? [{ name }] : []
      },
      url ? [[name, url]] : []
    )
  }

  if (source === 'uci') {
    const d = (await get(`https://archive.ics.uci.edu/api/dataset?id=${id}`)).data
    const url: string | undefined = d.data_url || undefined
    const name = `${String(d.name).replace(/[^\w-]+/g, '_').slice(0, 60)}.csv`
    return keep(
      {
        key,
        source,
        title: d.name,
        summary: clip(d.abstract, 900),
        link: d.repository_url,
        trust: d.intro_paper ? 'Research repository, linked to a paper' : 'Research repository',
        topic: topicOf(d.name, `${d.area ?? ''} ${d.abstract ?? ''}`),
        rows: d.num_instances ?? undefined,
        cols: d.variables?.length,
        sensitive: curated?.sensitive ?? SENSITIVE.test(`${d.name} ${d.abstract ?? ''}`),
        access: url ? 'download' : 'link',
        how: url ? undefined : 'UCI has no direct file for this one. Get it from the page.',
        columns: (d.variables ?? []).slice(0, 200).map((v: any) => ({ name: v.name, type: String(v.type || v.role || '').trim() })),
        target: d.target_col?.join(', ') || undefined,
        files: url ? [{ name }] : []
      },
      url ? [[name, url]] : []
    )
  }

  if (source === 'hf') {
    const info = await get(`https://huggingface.co/api/datasets/${id}`)
    const tree: any[] = await get(`https://huggingface.co/api/datasets/${id}/tree/main?recursive=true`)
    // Largest first, so the default is the main table rather than a small sample.
    const files = tree
      .filter((f) => f.type === 'file' && TABLE_FILE.test(f.path))
      .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
      .slice(0, 40)
    // Only the column names and types are read; the example rows in the answer are dropped.
    const size = await get(`https://datasets-server.huggingface.co/size?dataset=${encodeURIComponent(id)}`, 12000).catch(() => null)
    const split = size?.size?.splits?.[0]
    const first = split ? await get(`https://datasets-server.huggingface.co/first-rows?dataset=${encodeURIComponent(id)}&config=${encodeURIComponent(split.config)}&split=${encodeURIComponent(split.split)}`, 12000).catch(() => null) : null
    const urls = files.map((f): [string, string] => [f.path, `https://huggingface.co/datasets/${id}/resolve/main/${f.path.split('/').map(encodeURIComponent).join('/')}`])
    const gated = !!info.gated
    return keep(
      {
        key,
        source,
        title: id,
        summary: clip(info.description ?? info.cardData?.pretty_name, 900),
        link: `https://huggingface.co/datasets/${id}`,
        trust: 'Community upload, unchecked',
        topic: topicOf(id, `${info.description ?? ''} ${(info.tags ?? []).join(' ')}`),
        licence: [info.cardData?.license].flat().filter(Boolean).join(', ') || undefined,
        rows: size?.size?.dataset?.num_rows ?? undefined,
        cols: first?.features?.length,
        sensitive: SENSITIVE.test(`${id} ${info.description ?? ''}`),
        access: files.length && !gated ? 'download' : 'link',
        how: gated ? 'Gated: accept the terms on Hugging Face.' : files.length ? undefined : 'No table file the app can open.',
        columns: (first?.features ?? []).slice(0, 200).map((f: any) => ({ name: f.name, type: f.type?.dtype ?? f.type?._type ?? '' })),
        files: gated ? [] : files.map((f) => ({ name: f.path, size: f.size }))
      },
      gated ? [] : urls
    )
  }

  if (source === 'zenodo') {
    const h = await get(`https://zenodo.org/api/records/${id}`)
    const files = (h.files ?? []).filter((f: any) => TABLE_FILE.test(f.key)).slice(0, 40)
    return keep(
      { ...zenodoResult(h), summary: clip(h.metadata.description, 900), columns: [], files: files.map((f: any) => ({ name: f.key, size: f.size })) },
      files.map((f: any): [string, string] => [f.key, f.links.self])
    )
  }
  throw new Error('Unknown dataset')
}

// ---------------------------------------------------------------- bookmarks

const saved = (): string => join(dataDir(), 'bookmarks.json')

export function bookmarks(): SavedDataset[] {
  try {
    const list = JSON.parse(readFileSync(saved(), 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** Add or remove a bookmark and return the list, newest first. Works offline. */
export function setBookmark(r: FinderResult, on: boolean): SavedDataset[] {
  const rest = bookmarks().filter((b) => b.key !== r.key)
  if (on) {
    if (!(r.source in SOURCE_LABEL) || !/^https:\/\//i.test(r.link)) throw new Error('This dataset cannot be bookmarked.')
    const { key, source, title, summary, link, trust, topic, licence, rows, cols, sensitive, access, how } = r
    rest.unshift({ key, source, title: clip(title, 200), summary: clip(summary, 900), link, trust, topic, licence, rows, cols, sensitive, access, how, saved: new Date().toISOString() })
  }
  const list = rest.slice(0, 500)
  writeFileSync(saved(), JSON.stringify(list, null, 2))
  return list
}

// ---------------------------------------------------------------- where files go

const prefs = (): string => join(dataDir(), 'finder.json')

/** The folder the user chose for downloads, or nothing for the app's own folder. */
export function chosenFolder(): string | undefined {
  try {
    const f = JSON.parse(readFileSync(prefs(), 'utf8')).folder
    return typeof f === 'string' && existsSync(f) ? f : undefined
  } catch {
    return undefined
  }
}

/** Only the main process sets this, from the system's folder dialog (or back to the app's folder). */
export function setFolder(folder: string | undefined): void {
  writeFileSync(prefs(), JSON.stringify({ folder }))
}

/** Never write over a file that is already there: data.csv, data (2).csv, ... */
function freePath(folder: string, base: string, ext: string): string {
  let path = join(folder, base + ext)
  for (let n = 2; existsSync(path); n++) path = join(folder, `${base} (${n})${ext}`)
  return path
}

/** Can Python read Parquet files (PyArrow or fastparquet installed)? */
export function parquetReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = 'import importlib.util as u, sys; sys.exit(0 if u.find_spec("pyarrow") or u.find_spec("fastparquet") else 1)'
    execFile(loadSettings().pythonPath, ['-c', probe], { windowsHide: true, timeout: 20000 }, (e) => resolve(!e))
  })
}

// ---------------------------------------------------------------- download

let current: AbortController | null = null

export function cancelDownload(): void {
  current?.abort()
}

export async function downloadDataset(key: string, file: string, onProgress: (done: number, total?: number) => void): Promise<FinderDownload> {
  assertOnline()
  const detail = await datasetDetails(key)
  const url = fileUrls.get(key)?.get(file)
  if (!url) throw new Error('That file is not part of the dataset.')
  const ext = extname(file).toLowerCase().replace('.pq', '.parquet')
  if (!['.csv', '.tsv', '.parquet', '.xlsx'].includes(ext)) throw new Error('The finder only downloads CSV, TSV, Parquet and Excel files.')
  const folder = chosenFolder() ?? join(dataDir(), 'datasets', key.replace(/[^\w.-]+/g, '_'))
  if (!existsSync(folder)) mkdirSync(folder, { recursive: true })
  const base = file.split('/').pop()!.slice(0, -extname(file).length).replace(/[^\w.-]+/g, '_').slice(0, 80) || 'data'
  const path = freePath(folder, base, ext)
  const name = basename(path)
  const tmp = `${path}.part`

  current?.abort()
  const ctl = (current = new AbortController())
  const tooBig = `The file is larger than ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB. Get it from the page and open it yourself.`
  audit({ kind: 'dataset-search', detail: { download: detail.title, source: detail.source, file, url } })
  try {
    const r = await fetch(allowed(url), { signal: ctl.signal, headers: { 'User-Agent': 'NeuroTabs-Studio' } })
    if (!r.ok || !r.body) throw new Error(`The source answered ${r.status}`)
    allowed(r.url) // a redirect must also stay with the source
    const total = Number(r.headers.get('content-length')) || undefined
    if (total && total > MAX_DOWNLOAD_BYTES) throw new Error(tooBig)
    const out = createWriteStream(tmp)
    let done = 0
    let last = 0
    try {
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        done += chunk.length
        if (done > MAX_DOWNLOAD_BYTES) throw new Error(tooBig)
        if (!out.write(chunk)) await new Promise<void>((res) => out.once('drain', () => res()))
        if (Date.now() - last > 150) {
          last = Date.now()
          onProgress(done, total)
        }
      }
    } finally {
      await new Promise<void>((res) => out.end(() => res()))
    }
    renameSync(tmp, path)
    writeFileSync(
      `${path}.source.json`,
      JSON.stringify({ title: detail.title, source: SOURCE_LABEL[detail.source], page: detail.link, licence: detail.licence ?? 'Not stated', file, downloaded: new Date().toISOString() }, null, 2)
    )
    return { path, name, size: done }
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('Download cancelled.')
    throw e
  } finally {
    rmSync(tmp, { force: true })
    if (current === ctl) current = null
  }
}
