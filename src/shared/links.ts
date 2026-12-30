/**
 * The address a link opens in the default browser: an absolute http or https
 * URL. `null` for any other link, such as a relative or `mailto:` one, which
 * opens nothing.
 */
export function browserLink(href: string): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
}

/** A link in Markdown to the page at `address`, by what it says. */
export function markdownLink(label: string, address: string): string {
  const text = label
    .replace(/[\\[\]]/g, '\\$&')
    .replace(/\s+/g, ' ')
    .trim()
  return `[${text}](${/[()]/.test(address) ? `<${address}>` : address})`
}

/** What the names of hosts end with that nobody on the internet has. */
const PRIVATE_ENDINGS: ReadonlySet<string> = new Set([
  'arpa',
  'corp',
  'example',
  'home',
  'internal',
  'intra',
  'intranet',
  'invalid',
  'lan',
  'local',
  'localdomain',
  'localhost',
  'onion',
  'private',
  'test',
])

/** What stands before the ending of a country in the names that sites are registered under, as in `co.uk`. */
const REGISTRIES: ReadonlySet<string> = new Set([
  'ac',
  'co',
  'com',
  'edu',
  'go',
  'gob',
  'gouv',
  'gov',
  'ne',
  'net',
  'or',
  'org',
])

/** The names under which a host gives others a site of their own. */
const HOSTS_OF_SITES: ReadonlySet<string> = new Set([
  'blogspot.com',
  'firebaseapp.com',
  'fly.dev',
  'github.io',
  'gitlab.io',
  'herokuapp.com',
  'netlify.app',
  'notion.site',
  'onrender.com',
  'pages.dev',
  'readthedocs.io',
  'substack.com',
  'vercel.app',
  'web.app',
  'workers.dev',
])

/** Parts of sites that have an icon of their own, of those that are linked to often. */
const OWN_ICONS: ReadonlySet<string> = new Set([
  'aistudio.google.com',
  'calendar.google.com',
  'chrome.google.com',
  'cloud.google.com',
  'colab.research.google.com',
  'console.cloud.google.com',
  'developer.android.com',
  'developer.chrome.com',
  'developer.mozilla.org',
  'docs.google.com',
  'drive.google.com',
  'gemini.google.com',
  'mail.google.com',
  'maps.google.com',
  'marketplace.visualstudio.com',
  'play.google.com',
])

/**
 * The site the page at `address` is of, by the name it is registered under,
 * such as `github.com` for `https://docs.github.com/pages`; `null` for one on
 * this computer or its network. No more of an address is told to who has the
 * icons of sites: the rest of a host's name says where the page is, and can
 * hold anything, as whoever has a name answers for all that is under it.
 */
export function siteOf(address: string): string | null {
  const host = new URL(address).hostname.toLowerCase().replace(/\.$/, '')
  const parts = host.split('.')
  const ending = parts.at(-1)!
  // No address of numbers either.
  if (parts.length < 2 || !/^(?:[a-z]+|xn--[a-z\d-]+)$/.test(ending)) return null
  if (PRIVATE_ENDINGS.has(ending)) return null
  if (OWN_ICONS.has(host)) return host
  const isUnderCountry = ending.length === 2 && REGISTRIES.has(parts.at(-2)!)
  const isUnderHost = HOSTS_OF_SITES.has(parts.slice(-2).join('.'))
  return parts.slice(isUnderCountry || isUnderHost ? -3 : -2).join('.')
}

/** The icon of a site, for beside links to it. */
export type SiteIcon =
  /** Its picture, as a `data:` address. */
  | { kind: 'icon'; url: string }
  | { kind: 'none' }
  /** Nobody could be asked, as while the computer is offline. */
  | { kind: 'unknown' }

/** Hoot's repository on GitHub. */
export const HOOT_REPOSITORY_URL = 'https://github.com/Levix0501/hoot'

/** Where a bug in Hoot, or an idea for it, is reported. */
export const HOOT_NEW_ISSUE_URL = `${HOOT_REPOSITORY_URL}/issues/new`

/** The page of Hoot's release of a version, which tells what it changed. */
export function releaseNotesUrl(version: string): string {
  return `${HOOT_REPOSITORY_URL}/releases/tag/v${encodeURIComponent(version)}`
}
