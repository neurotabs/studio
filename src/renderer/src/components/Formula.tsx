import { Fragment } from 'react'

/** Split an Excel formula into coloured pieces: cell references, functions, numbers, text and operators. */
const TOKEN = /("(?:[^"]|"")*")|(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)|([A-Za-z_][A-Za-z0-9_.]*)(?=\()|(\d+(?:\.\d+)?%?)|([+\-*/^&=<>(),:;%])/g

export function Formula({ text }: { text: string }): JSX.Element {
  if (!text.startsWith('=')) return <span>{text}</span>
  const out: JSX.Element[] = []
  let last = 0
  let k = 0
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0
    if (i > last) out.push(<Fragment key={k++}>{text.slice(last, i)}</Fragment>)
    const cls = m[1] ? 'f-str' : m[2] ? 'f-ref' : m[3] ? 'f-fn' : m[4] ? 'f-num' : 'f-op'
    out.push(
      <span key={k++} className={cls}>
        {m[0]}
      </span>
    )
    last = i + m[0].length
  }
  if (last < text.length) out.push(<Fragment key={k++}>{text.slice(last)}</Fragment>)
  return <span className="formula">{out}</span>
}

/** A before/after pair: the old value struck through in red, the new one in green. Formulas keep their colours. */
export function Diff({ before, after }: { before?: string; after: string }): JSX.Element {
  const had = before !== undefined && before !== '' && before !== null
  return (
    <span className="diff">
      {had && (
        <del className="diff-old">
          <Formula text={String(before)} />
        </del>
      )}
      <ins className={`diff-new ${had ? 'changed' : 'added'}`}>
        <Formula text={after} />
      </ins>
    </span>
  )
}
