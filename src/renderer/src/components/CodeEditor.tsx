import { forwardRef, Fragment, KeyboardEventHandler, ReactNode, useMemo } from 'react'

const KEYWORDS = new Set(
  'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'.split(' ')
)
const CONSTANTS = new Set(['True', 'False', 'None', 'self', 'cls'])
const BUILTINS = new Set(
  'print len range list dict set tuple str int float bool bytes type isinstance issubclass sum min max abs round sorted reversed enumerate zip map filter any all open input iter next getattr setattr hasattr vars dir id hash repr format super object Exception ValueError TypeError KeyError IndexError'.split(' ')
)

type Kind = 'kw' | 'const' | 'str' | 'com' | 'num' | 'builtin' | 'fn' | 'deco' | null

// One pass over the source. Order matters: comments and strings first, so keywords inside them stay plain.
const TOKEN = new RegExp(
  [
    '(#[^\\n]*)', // 1 comment
    '((?:[rRbBuUfF]{1,2})?(?:"""[\\s\\S]*?(?:"""|$)|\'\'\'[\\s\\S]*?(?:\'\'\'|$)|"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?))', // 2 string
    '(@[A-Za-z_][\\w.]*)', // 3 decorator
    '(\\b(?:0[xX][0-9a-fA-F_]+|\\d[\\d_]*\\.?\\d*(?:[eE][+-]?\\d+)?j?|\\.\\d+(?:[eE][+-]?\\d+)?)\\b)', // 4 number
    '([A-Za-z_]\\w*)' // 5 identifier
  ].join('|'),
  'g'
)

/** Colour Python source. Returns React elements only (no innerHTML). */
export function highlightPython(code: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let key = 0
  let prevWord = ''
  const push = (text: string, kind: Kind): void => {
    out.push(kind ? <span key={key++} className={`tok-${kind}`}>{text}</span> : <Fragment key={key++}>{text}</Fragment>)
  }
  for (const m of code.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) {
      push(code.slice(last, at), null)
      // keep track of "def name" / "class name"
      if (code.slice(last, at).trim()) prevWord = ''
    }
    const [text, com, str, deco, num, id] = m
    if (com) push(text, 'com')
    else if (str) push(text, 'str')
    else if (deco) push(text, 'deco')
    else if (num) push(text, 'num')
    else if (id) {
      const next = code.slice(at + text.length).match(/^\s*\(/)
      let kind: Kind = null
      if (KEYWORDS.has(text)) kind = 'kw'
      else if (CONSTANTS.has(text)) kind = 'const'
      else if (prevWord === 'def' || prevWord === 'class') kind = 'fn'
      else if (BUILTINS.has(text) && next) kind = 'builtin'
      else if (next) kind = 'fn'
      push(text, kind)
      prevWord = text
      last = at + text.length
      continue
    }
    prevWord = ''
    last = at + text.length
  }
  if (last < code.length) push(code.slice(last), null)
  return out
}

interface Props {
  value: string
  onChange: (v: string) => void
  onBlur?: () => void
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>
  placeholder?: string
  label?: string
  className?: string
  readOnly?: boolean
}

/**
 * A code box with Python colours. The coloured text is drawn behind a transparent textarea that has
 * exactly the same font and layout, so typing, the caret and selection work as in any textarea.
 */
export const CodeEditor = forwardRef<HTMLTextAreaElement, Props>(function CodeEditor(
  { value, onChange, onBlur, onKeyDown, placeholder, label, className = '', readOnly },
  ref
) {
  const colored = useMemo(() => highlightPython(value), [value])
  return (
    <div className={`code-editor ${className}`}>
      <pre className="code-hl" aria-hidden="true">
        {colored}
        {'\n'}
      </pre>
      <textarea
        ref={ref}
        className="code-input"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    </div>
  )
})
