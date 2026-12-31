import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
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

/** How long a kept icon is good for: a week, as Google says of its pictures. */
const MAX_AGE_MS = 7 * 24 * 60 * 60_000

/**
 * The icons of sites, which Google is asked for, each once: by the name of
 * the site alone (see `siteOf`), without cookies. They are kept on disk, so
 * that the next Hoot shows them at once, and offline too.
 */
export class SiteIcons {
  private readonly icons = new Map<string, Promise<SiteIcon>>()
  private failures = 0
  private pausedUntil = 0

  constructor(
    private readonly options: {
      /** Where the icons are kept, a file each. */
      folder: string
      fetch(url: string, init: RequestInit): Promise<Response>
      now?(): number
    },
  ) {}

  /** The icon of the site named `site`. */
  icon(site: string): Promise<SiteIcon> {
    const known = this.icons.get(site)
    if (known !== undefined) return known
    const found = this.find(site)
    this.icons.set(site, found)
    return found
  }

  private async find(site: string): Promise<SiteIcon> {
    const kept = await this.read(site)
    if (kept !== null) {
      // Nobody waits for a new one, which the next Hoot shows.
      if (kept.isOld) void this.ask(site)
      return { kind: 'icon', url: kept.url }
    }
    const icon = await this.ask(site)
    if (icon.kind === 'unknown') this.icons.delete(site)
    return icon
  }

  /** Asks Google, unless that failed a moment ago, and keeps the icon it has. */
  private async ask(site: string): Promise<SiteIcon> {
    if (this.now() < this.pausedUntil) return { kind: 'unknown' }
    try {
      const icon = await this.request(site)
      if (icon.kind === 'icon') await this.keep(site, icon.url)
      return icon
    } catch {
      this.pause()
      return { kind: 'unknown' }
    }
  }

  private async request(site: string): Promise<SiteIcon> {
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

  /** The file of a site's icon, by a hash of the name: `aux.com`, say, names no file on Windows. */
  private file(site: string): string {
    return path.join(this.options.folder, createHash('sha256').update(site).digest('hex'))
  }

  private async read(site: string): Promise<{ url: string; isOld: boolean } | null> {
    const file = this.file(site)
    try {
      const [url, { mtimeMs }] = await Promise.all([fs.readFile(file, 'utf8'), fs.stat(file)])
      // A computer that lost its power can leave an empty one.
      if (!url.startsWith('data:image/')) return null
      return { url, isOld: this.now() - mtimeMs > MAX_AGE_MS }
    } catch {
      return null
    }
  }

  private async keep(site: string, url: string): Promise<void> {
    const file = this.file(site)
    try {
      await fs.mkdir(this.options.folder, { recursive: true })
      await fs.writeFile(`${file}.new`, url)
      await fs.rename(`${file}.new`, file)
    } catch (error) {
      // It shows all the same, and the next Hoot asks for it again.
      console.error(`Could not keep the icon of ${site}:`, error)
    }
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
