import type { Topic } from './finderTopics'

/**
 * Dataset Finder: the app (not the AI) asks public dataset sources and shows what they say.
 * A fact the source does not state is left empty and shown as "Not stated". Nothing is guessed.
 */

export type FinderSource = 'openml' | 'uci' | 'hf' | 'zenodo' | 'curated'

export const SOURCE_LABEL: Record<FinderSource, string> = {
  openml: 'OpenML',
  uci: 'UCI',
  hf: 'Hugging Face',
  zenodo: 'Zenodo',
  curated: 'NeuroTabs list'
}

export interface FinderResult {
  /** `source:id`, used to ask for details and to download. */
  key: string
  source: FinderSource
  title: string
  summary: string
  /** The dataset's own page. */
  link: string
  trust: string
  topic: Topic
  licence?: string
  rows?: number
  cols?: number
  /** Looks like health or personal data. */
  sensitive: boolean
  /** 'link': the app cannot download it (account, application or no table file). */
  access: 'download' | 'link'
  /** How to get access, for link-only entries. */
  how?: string
}

export interface FinderFile {
  name: string
  size?: number
}

export interface FinderDetail extends FinderResult {
  columns: { name: string; type: string }[]
  target?: string
  files: FinderFile[]
}

export interface FinderSearch {
  results: FinderResult[]
  /** Sources that could not be reached. */
  failed: string[]
}

/** A dataset the user saved. Only what is needed to show and reopen it; nothing is downloaded. */
export interface SavedDataset extends FinderResult {
  saved: string
}

/** One source has answered while a search is still running. */
export interface FinderProgress {
  id: number
  source: FinderSource
  results: FinderResult[]
  ok: boolean
}

export interface FinderDownload {
  path: string
  name: string
  size: number
}

export const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
