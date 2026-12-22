import { useEffect, useRef, useState } from 'react'
import type { SessionMeta } from '@shared/types'
import { api } from '../api'
import { IClose, IPencil, IPin, ISearch, ITrash } from './Icons'

function bucket(iso: string): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const day = 86400000
  const t = new Date(iso).getTime()
  if (t >= today.getTime()) return 'Today'
  if (t >= today.getTime() - day) return 'Yesterday'
  if (t >= today.getTime() - 7 * day) return 'Previous 7 days'
  if (t >= today.getTime() - 30 * day) return 'Previous 30 days'
  return 'Older'
}

interface Props {
  sessions: SessionMeta[]
  currentId: string | null
  running: Set<string>
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onPatch: (id: string, patch: { title?: string; pinned?: boolean }) => void
}

/** Saved analyses: search, pinned first, then grouped by date. Stored locally. */
export function HistoryList({ sessions, currentId, running, onOpen, onDelete, onPatch }: Props): JSX.Element {
  const [confirm, setConfirm] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Set<string> | null>(null)
  const editRef = useRef<HTMLInputElement>(null)

  // Search titles and conversation text (on this computer), debounced.
  useEffect(() => {
    if (!query.trim()) return setHits(null)
    const t = window.setTimeout(() => api.searchSessions(query).then((ids) => setHits(new Set(ids))), 180)
    return () => window.clearTimeout(t)
  }, [query, sessions])

  useEffect(() => {
    if (editing) editRef.current?.select()
  }, [editing])

  const visible = hits ? sessions.filter((s) => hits.has(s.id)) : sessions
  const groups: [string, SessionMeta[]][] = []
  const pinned = visible.filter((s) => s.pinned)
  if (pinned.length) groups.push(['Pinned', pinned])
  for (const s of visible.filter((x) => !x.pinned)) {
    const b = bucket(s.updatedAt)
    const g = groups.find(([k]) => k === b)
    if (g) g[1].push(s)
    else groups.push([b, [s]])
  }

  const commit = (id: string): void => {
    if (draft.trim()) onPatch(id, { title: draft.trim() })
    setEditing(null)
  }

  return (
    <div className="history">
      {sessions.length > 0 && (
        <label className="hist-search">
          <ISearch size={13} />
          <input
            placeholder="Search analyses"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
          {query && (
            <button className="hist-clear" onClick={() => setQuery('')} title="Clear">
              <IClose size={11} />
            </button>
          )}
        </label>
      )}
      <div className="hist-scroll">
        {sessions.length === 0 && <div className="side-empty">Your analyses will appear here.</div>}
        {hits && visible.length === 0 && <div className="side-empty">No analysis matches "{query}".</div>}
        {groups.map(([label, list]) => (
          <div key={label} className="history-group">
            <div className="side-title">{label}</div>
            {list.map((s) => (
              <div
                key={s.id}
                className={`hist ${currentId === s.id ? 'on' : ''} ${editing === s.id ? 'editing' : ''}`}
                onMouseLeave={() => confirm === s.id && setConfirm(null)}
              >
                {editing === s.id ? (
                  <input
                    ref={editRef}
                    className="hist-edit"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => commit(s.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commit(s.id)
                      if (e.key === 'Escape') setEditing(null)
                    }}
                  />
                ) : (
                  <button
                    className="hist-open"
                    onClick={() => onOpen(s.id)}
                    onDoubleClick={() => {
                      setDraft(s.title)
                      setEditing(s.id)
                    }}
                    title={s.title}
                  >
                    {running.has(s.id) && <span className="spinner sm" />}
                    <span className="hist-title">{s.title}</span>
                    {s.mode === 'ds' && <span className="hist-ds" title="Data science mode">DS</span>}
                  </button>
                )}
                {editing !== s.id &&
                  (confirm === s.id ? (
                    <button className="hist-act confirm" onClick={() => onDelete(s.id)} title="Delete this analysis permanently">
                      Delete
                    </button>
                  ) : (
                    <span className="hist-acts">
                      <button className={`hist-act ${s.pinned ? 'pinned' : ''}`} onClick={() => onPatch(s.id, { pinned: !s.pinned })} title={s.pinned ? 'Unpin' : 'Pin'}>
                        <IPin size={13} />
                      </button>
                      <button
                        className="hist-act"
                        onClick={() => {
                          setDraft(s.title)
                          setEditing(s.id)
                        }}
                        title="Rename"
                      >
                        <IPencil size={13} />
                      </button>
                      <button className="hist-act del" onClick={() => setConfirm(s.id)} title="Delete">
                        <ITrash size={13} />
                      </button>
                    </span>
                  ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
