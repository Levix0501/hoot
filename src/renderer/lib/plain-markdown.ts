/** A text without the marks Markdown has within a line; code keeps its own. */
export function unmarked(text: string): string {
  const codes: string[] = []
  return text
    .replace(/`([^`]+)`/g, (_marked, code: string) => `\0${codes.push(code) - 1}\0`)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/(^|\s)(\*|__?)(\S|\S.*?\S)\2(?=[\s,:;!?]|\.(?!\w)|$)/g, '$1$3')
    .replace(/\0(\d+)\0/g, (_place, index: string) => codes[Number(index)]!)
    .trim()
}

/** A text of Markdown on one line, without its marks, for where only the start of it shows. */
export function onOneLine(text: string): string {
  return unmarked(text.replace(/^\s*(?:(?:#{1,6}|[>*+-]|\d+\.)\s+)+/gm, '').replace(/\s+/g, ' '))
}
