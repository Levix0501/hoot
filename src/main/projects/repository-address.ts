import { safeName } from '../worktrees/layout'

export interface RepositoryAddress {
  /** The address `git clone` takes. */
  url: string
  /** What a folder of the repository is called. */
  name: string
}

/** Sites whose repositories are all at `/owner/repository`, with their pages below. */
const OWNER_AND_NAME = new Set([
  'github.com',
  'www.github.com',
  'bitbucket.org',
  'codeberg.org',
  'gitee.com',
])

/**
 * The repository an address stands for, or `null` for none: a URL, also of a
 * page of the repository, as copied from a browser; an SSH address, such as
 * `git@github.com:owner/repo.git`; `owner/repo` on GitHub; or a command that
 * clones it, as GitHub offers to copy.
 */
export function parseRepositoryAddress(text: string): RepositoryAddress | null {
  const words = text.trim().split(/\s+/)
  if (words.length === 1) return repositoryAt(words[0]!)
  if (!/^(git|gh repo) clone\s/.test(text.trim())) return null
  // After its options, some of which take a value.
  for (const word of words.slice(2)) {
    const address = repositoryAt(word)
    if (address !== null) return address
  }
  return null
}

function repositoryAt(address: string): RepositoryAddress | null {
  if (/^(https?|ssh|git|file):\/\//i.test(address)) return repositoryAtUrl(address)
  // As SSH writes it, `user@host:path`; one letter before the colon is a disk of Windows.
  const ssh = /^(?:[^\s@:/]+@)?\w[^\s@:/]+:(?!\/\/)([^\s:]+)$/.exec(address)
  if (ssh) return named(address, ssh[1]!)
  // A URL typed without its `https://`.
  if (/^[\w-]+(\.[\w-]+)+\/./.test(address)) return repositoryAtUrl(`https://${address}`)
  if (/^[\w-]+\/[\w.-]+$/.test(address)) return repositoryAtUrl(`https://github.com/${address}`)
  return null
}

function repositoryAtUrl(address: string): RepositoryAddress | null {
  if (!URL.canParse(address)) return null
  const url = new URL(address)
  // Not a host that a program Git runs could take for an option of its own.
  if (url.protocol !== 'file:' && !/^\w/.test(url.hostname)) return null
  url.search = ''
  url.hash = ''
  // GitLab puts the pages of a repository below `/-/`.
  const parts = url.pathname
    .split('/-/')[0]!
    .split('/')
    .filter((part) => part !== '')
  if (OWNER_AND_NAME.has(url.hostname)) {
    if (parts.length < 2) return null
    parts.length = 2
  }
  url.pathname = `/${parts.join('/')}`
  return named(url.href, url.pathname)
}

/** The address of a repository, with the name the end of its path gives it. */
function named(url: string, path: string): RepositoryAddress | null {
  const last = path.split('/').findLast((part) => part !== '') ?? ''
  // Windows takes no folder whose name ends in a dot.
  const name = safeName(decoded(last).replace(/\.git$/i, '')).replace(/\.+$/, '')
  return name === '' ? null : { url, name }
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
