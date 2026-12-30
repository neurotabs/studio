export function visibleText(t: string, streaming?: boolean): { text: string; writingCode: boolean } {
  if (!streaming) return { text: t, writingCode: false }
  const i = t.indexOf('```')
  return i >= 0 ? { text: t.slice(0, i), writingCode: true } : { text: t, writingCode: false }
}
