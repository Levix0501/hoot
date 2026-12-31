import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SiteIcons } from './site-icons'
import { removeTestFolder } from './test-support'

type Fetch = (url: string, init: RequestInit) => Promise<Response>

const picture = (bytes = 4) =>
  new Response(new Uint8Array(bytes).fill(7), { headers: { 'content-type': 'image/png' } })

/** The icon that `picture` is. */
const iconOf = (bytes = 4) => ({
  kind: 'icon',
  url: `data:image/png;base64,${btoa('\x07'.repeat(bytes))}`,
})

const DAY_MS = 24 * 60 * 60_000

let folder: string

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-site-icons-'))
})

afterEach(() => removeTestFolder(folder))

it('asks Google for the icon of a site once, by its name alone and without cookies', async () => {
  const fetch = vi.fn<Fetch>(async () => picture())
  const icons = new SiteIcons({ folder, fetch })
  const both = await Promise.all([icons.icon('github.com'), icons.icon('github.com')])
  expect(both).toEqual([iconOf(), iconOf()])
  expect(await icons.icon('github.com')).toEqual(iconOf())
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, init] = fetch.mock.calls[0]!
  expect(url).toBe('https://www.google.com/s2/favicons?domain=github.com&sz=64')
  expect(init.credentials).toBe('omit')
})

it('takes the globe Google sends for a site without an icon as none, and what is too large to be one', async () => {
  const globe = new Response(new Uint8Array(4), {
    status: 404,
    headers: { 'content-type': 'image/png' },
  })
  const fetch = vi.fn<Fetch>().mockResolvedValueOnce(globe).mockResolvedValueOnce(picture(40_000))
  const icons = new SiteIcons({ folder, fetch })
  expect(await icons.icon('no-icon.com')).toEqual({ kind: 'none' })
  expect(await icons.icon('huge.com')).toEqual({ kind: 'none' })
  await icons.icon('no-icon.com')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('asks nobody for a while once that failed, and longer each time it does', async () => {
  let now = 0
  let online = false
  const allAsked = Promise.withResolvers<void>()
  const fetch = vi.fn<Fetch>(async () => {
    if (online) return picture()
    if (fetch.mock.calls.length >= 3) allAsked.resolve()
    await allAsked.promise
    throw new Error('offline')
  })
  const icons = new SiteIcons({ folder, fetch, now: () => now })
  const sites = ['a.com', 'b.com', 'c.com']
  const unknown = { kind: 'unknown' }
  expect(await Promise.all(sites.map((site) => icons.icon(site)))).toEqual(sites.map(() => unknown))
  expect(fetch).toHaveBeenCalledTimes(3)

  now = 29_000
  expect(await icons.icon('a.com')).toEqual(unknown)
  expect(fetch).toHaveBeenCalledTimes(3)
  now = 31_000
  expect(await icons.icon('a.com')).toEqual(unknown)
  expect(fetch).toHaveBeenCalledTimes(4)
  now = 31_000 + 59_000
  expect(await icons.icon('a.com')).toEqual(unknown)
  expect(fetch).toHaveBeenCalledTimes(4)

  online = true
  now = 31_000 + 61_000
  expect((await icons.icon('a.com')).kind).toBe('icon')
})

it('takes an answer that is no icon for a failure', async () => {
  const fetch = vi.fn<Fetch>(async () => new Response('busy', { status: 429 }))
  const icons = new SiteIcons({ folder, fetch, now: () => 0 })
  expect(await icons.icon('a.com')).toEqual({ kind: 'unknown' })
  expect(await icons.icon('b.com')).toEqual({ kind: 'unknown' })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps icons for the next Hoot, which asks nobody for them, but for those there were none of', async () => {
  const globe = new Response(new Uint8Array(4), { status: 404 })
  const first = vi.fn<Fetch>().mockResolvedValueOnce(picture()).mockResolvedValueOnce(globe)
  const icons = new SiteIcons({ folder, fetch: first })
  await icons.icon('github.com')
  await icons.icon('no-icon.com')

  const fetch = vi.fn<Fetch>(async () => {
    throw new Error('offline')
  })
  const next = new SiteIcons({ folder, fetch })
  expect(await next.icon('no-icon.com')).toEqual({ kind: 'unknown' })
  expect(fetch).toHaveBeenCalledTimes(1)
  // Though nobody is asked now, as that failed.
  expect(await next.icon('github.com')).toEqual(iconOf())
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('shows an icon kept for over a week at once, and has a new one for the next Hoot', async () => {
  await new SiteIcons({ folder, fetch: async () => picture() }).icon('github.com')
  const later = (days: number, fetch: Fetch) =>
    new SiteIcons({ folder, fetch, now: () => Date.now() + days * DAY_MS }).icon('github.com')

  const fetch = vi.fn<Fetch>(async () => {
    throw new Error('offline')
  })
  expect(await later(6, fetch)).toEqual(iconOf())
  expect(fetch).not.toHaveBeenCalled()
  expect(await later(8, fetch)).toEqual(iconOf())
  expect(fetch).toHaveBeenCalledTimes(1)

  const slow = Promise.withResolvers<Response>()
  expect(await later(8, () => slow.promise)).toEqual(iconOf())
  slow.resolve(picture(8))
  await expect.poll(() => later(0, fetch)).toEqual(iconOf(8))
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('asks again for an icon whose file has nothing in it', async () => {
  await new SiteIcons({ folder, fetch: async () => picture() }).icon('github.com')
  const [file] = fs.readdirSync(folder)
  fs.writeFileSync(path.join(folder, file!), '')
  const next = new SiteIcons({ folder, fetch: async () => picture(8) })
  expect(await next.icon('github.com')).toEqual(iconOf(8))
})

it('has an icon that cannot be kept all the same', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const file = path.join(folder, 'file')
  fs.writeFileSync(file, '')
  const icons = new SiteIcons({ folder: file, fetch: async () => picture() })
  expect(await icons.icon('github.com')).toEqual(iconOf())
  expect(error).toHaveBeenCalledTimes(1)
  error.mockRestore()
})
