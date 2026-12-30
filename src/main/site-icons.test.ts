import { expect, it, vi } from 'vitest'
import { SiteIcons } from './site-icons'

type Fetch = (url: string, init: RequestInit) => Promise<Response>

const picture = (bytes = 4) =>
  new Response(new Uint8Array(bytes).fill(7), { headers: { 'content-type': 'image/png' } })

it('asks Google for the icon of a site once, by its name alone and without cookies', async () => {
  const fetch = vi.fn<Fetch>(async () => picture())
  const icons = new SiteIcons({ fetch })
  const both = await Promise.all([icons.icon('github.com'), icons.icon('github.com')])
  const icon = { kind: 'icon', url: `data:image/png;base64,${btoa('\x07'.repeat(4))}` }
  expect(both).toEqual([icon, icon])
  expect(await icons.icon('github.com')).toEqual(icon)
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
  const icons = new SiteIcons({ fetch })
  expect(await icons.icon('no-icon.com')).toEqual({ kind: 'none' })
  expect(await icons.icon('huge.com')).toEqual({ kind: 'none' })
  await icons.icon('no-icon.com')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('asks nobody for a while once that failed, and longer each time it does', async () => {
  let now = 0
  let online = false
  const fetch = vi.fn<Fetch>(async () => {
    if (!online) throw new Error('offline')
    return picture()
  })
  const icons = new SiteIcons({ fetch, now: () => now })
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
  const icons = new SiteIcons({ fetch, now: () => 0 })
  expect(await icons.icon('a.com')).toEqual({ kind: 'unknown' })
  expect(await icons.icon('b.com')).toEqual({ kind: 'unknown' })
  expect(fetch).toHaveBeenCalledTimes(1)
})
