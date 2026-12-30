import type { SiteIcon } from '../shared/links'

/** Google's icons of sites, by their names. */
const SERVICE = 'https://www.google.com/s2/favicons'

/** How large they are asked for: sharp on any screen where they are as large as text. */
const SIZE = 64

/** A larger answer is no icon. */
const MAX_BYTES = 32 * 1024

const TIMEOUT_MS = 10_000

/** How long nobody is asked after that failed: twice as long each time it goes on, up to the last. */
const PAUSE_MS = { first: 30_000, longest: 10 * 60_000 }

/**
 * The icons of sites, which Google is asked for, each once: by the name of
 * the site alone (see `siteOf`), without cookies.
 */
export class SiteIcons {
  private readonly icons = new Map<string, Promise<SiteIcon>>()
  private failures = 0
  private pausedUntil = 0

  constructor(
    private readonly options: {
      fetch(url: string, init: RequestInit): Promise<Response>
      now?(): number
    },
  ) {}

  /** The icon of the site named `site`. */
  icon(site: string): Promise<SiteIcon> {
    const known = this.icons.get(site)
    if (known !== undefined) return known
    if (this.now() < this.pausedUntil) return Promise.resolve({ kind: 'unknown' })
    const asked = this.ask(site).catch((): SiteIcon => {
      this.icons.delete(site)
      this.pause()
      return { kind: 'unknown' }
    })
    this.icons.set(site, asked)
    return asked
  }

  private async ask(site: string): Promise<SiteIcon> {
    const response = await this.options.fetch(
      `${SERVICE}?domain=${encodeURIComponent(site)}&sz=${SIZE}`,
      { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) },
    )
    const type = response.headers.get('content-type') ?? ''
    // For a site without one, it still sends a picture of a globe.
    const has = response.ok && type.startsWith('image/')
    if (!has && response.status !== 404) throw new Error(`Google answered ${response.status}.`)
    this.failures = 0
    if (!has) return { kind: 'none' }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return { kind: 'none' }
    return { kind: 'icon', url: `data:${type};base64,${bytes.toString('base64')}` }
  }

  private pause(): void {
    const now = this.now()
    // Several can fail at once.
    if (now < this.pausedUntil) return
    this.pausedUntil = now + Math.min(PAUSE_MS.first * 2 ** this.failures, PAUSE_MS.longest)
    this.failures += 1
  }

  private now(): number {
    return (this.options.now ?? Date.now)()
  }
}
