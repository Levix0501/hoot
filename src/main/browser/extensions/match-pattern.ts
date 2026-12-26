/** A match pattern of an extension's manifest, such as `*://*.example.com/*`, in its parts. */
interface MatchPattern {
  schemes: readonly string[]
  host: string
  path: string
}

/** The parts of a match pattern; `null` for what is none, which matches nothing. */
function readPattern(pattern: string): MatchPattern | null {
  if (pattern === '<all_urls>') {
    return { schemes: ['http', 'https', 'ws', 'wss', 'ftp', 'file'], host: '*', path: '/*' }
  }
  const parts = /^(\*|https?|wss?|ftp|file):\/\/(\*|\*\.[^/*]+|[^/*]*)(\/.*)$/.exec(pattern)
  if (parts === null) return null
  const scheme = parts[1]!
  return {
    schemes: scheme === '*' ? ['http', 'https', 'ws', 'wss'] : [scheme],
    host: parts[2]!,
    path: parts[3]!,
  }
}

/** Whether `text` is as `glob` says, in which each `*` stands for any text. */
export function matchesGlob(glob: string, text: string): boolean {
  const parts = glob.split('*')
  if (parts.length === 1) return text === glob
  const first = parts.shift()!
  const last = parts.pop()!
  const end = text.length - last.length
  if (end < first.length || !text.startsWith(first) || !text.endsWith(last)) return false
  let at = first.length
  for (const part of parts) {
    const found = text.indexOf(part, at)
    if (found === -1 || found + part.length > end) return false
    at = found + part.length
  }
  return true
}

/** Whether a pattern's host has `host`, which may be another pattern's. */
function coversHost(pattern: string, host: string): boolean {
  if (pattern === '*') return true
  if (!pattern.startsWith('*.')) return pattern === host
  const domain = pattern.slice(2)
  const named = host.startsWith('*.') ? host.slice(2) : host
  return named === domain || named.endsWith(`.${domain}`)
}

/** Whether one of the match patterns has the address `url`. */
export function matchesUrl(patterns: readonly string[], url: string): boolean {
  const address = URL.parse(url)
  if (address === null) return false
  return patterns.some((text) => {
    const pattern = readPattern(text)
    return (
      pattern !== null &&
      pattern.schemes.includes(address.protocol.slice(0, -1)) &&
      coversHost(pattern.host, pattern.host.includes(':') ? address.host : address.hostname) &&
      matchesGlob(pattern.path, address.pathname + address.search)
    )
  })
}

/** Whether every address that the match pattern `asked` has is one of the match pattern `given`'s. */
export function coversPattern(given: string, asked: string): boolean {
  const outer = readPattern(given)
  const inner = readPattern(asked)
  return (
    outer !== null &&
    inner !== null &&
    inner.schemes.every((scheme) => outer.schemes.includes(scheme)) &&
    coversHost(outer.host, inner.host) &&
    matchesGlob(outer.path, inner.path)
  )
}
