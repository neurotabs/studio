import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { CellOutput } from '@shared/types'
import { api } from '../api'
import { ICopy, IDownload, IExpand } from './Icons'
import { ImageViewer } from './ImageViewer'
import { PinButton } from './PinButton'

/** A chart or image with a hover toolbar (zoom, copy, export) and a full-screen viewer. */
function ImageOutput({ data, name }: { data: string; name: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const flash = (t: string): void => {
    setMsg(t)
    window.setTimeout(() => setMsg(null), 1600)
  }
  return (
    <div className="out-img">
      <img src={`data:image/png;base64,${data}`} alt="figure" onClick={() => setOpen(true)} title="Click to zoom" />
      <div className="img-tools">
        <button onClick={() => setOpen(true)} title="Zoom">
          <IExpand size={13} /> Zoom
        </button>
        <button onClick={async () => (await api.copyImage(data)) && flash('Copied')} title="Copy image">
          <ICopy size={13} />
        </button>
        <button onClick={async () => (await api.saveImage(data, name)) && flash('Saved')} title="Export PNG">
          <IDownload size={13} /> Export
        </button>
        <PinButton type="image" data={{ kind: 'image', data }} title="Pinned figure" />
      </div>
      {msg && <div className="img-flash">{msg}</div>}
      {open && createPortal(<ImageViewer data={data} name={name} onClose={() => setOpen(false)} />, document.body)}
    </div>
  )
}

export function Output({ o, name }: { o: CellOutput; name?: string }): JSX.Element {
  switch (o.type) {
    case 'stream':
      return <pre className={`out-stream ${o.name}`}>{o.text.replace(/\s+$/, '')}</pre>
    case 'text':
      return <pre className="out-stream">{o.data}</pre>
    case 'html':
      // HTML comes from pandas.to_html in the local kernel (values are escaped by pandas).
      return (
        <div className="out-html-wrap">
          <div className="out-html" dangerouslySetInnerHTML={{ __html: o.data }} />
          <PinButton className="html-pin" type="html" data={{ kind: 'html', html: o.data }} title="Pinned table" />
        </div>
      )
    case 'image':
      return <ImageOutput data={o.data} name={name ?? 'chart'} />
    case 'error':
      return (
        <pre className="out-error">
          <b>
            {o.ename}: {o.evalue}
          </b>
          {o.traceback ? '\n' + o.traceback : ''}
        </pre>
      )
  }
}

export function Outputs({ outputs, name = 'chart' }: { outputs: CellOutput[]; name?: string }): JSX.Element {
  const images = outputs.filter((o) => o.type === 'image').length
  let n = 0
  return (
    <>
      {outputs.map((o, i) => (
        <Output key={i} o={o} name={o.type === 'image' ? (images > 1 ? `${name}-${++n}` : name) : undefined} />
      ))}
    </>
  )
}
