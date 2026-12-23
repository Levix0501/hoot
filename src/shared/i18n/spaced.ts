/** The characters of Chinese and Japanese, which are written without spaces. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff]/

/**
 * A sentence of Chinese or Japanese around names that may be in its own
 * characters or not, such as `终端` and `Claude Code`: it has a space only
 * between them and a name in other letters.
 */
export function spaced(texts: TemplateStringsArray, ...names: (string | number | null)[]): string {
  return names.map(String).reduce((said, name, index) => {
    const next = texts[index + 1] ?? ''
    const before = UNSPACED.test(said.slice(-1)) && !UNSPACED.test(name.slice(0, 1)) ? ' ' : ''
    const after = UNSPACED.test(next.slice(0, 1)) && !UNSPACED.test(name.slice(-1)) ? ' ' : ''
    return `${said}${before}${name}${after}${next}`
  }, texts[0] ?? '')
}
