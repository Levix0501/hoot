import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TellEvent } from './extension-api'
import { ExtensionTabs, type TabsWindow } from './extension-tabs'
import { callMethod, FakePage, READER, runningExtension } from './test-support'

const window = {
  id: 7,
  getBounds: () => ({ x: 1, y: 2, width: 800, height: 600 }),
  isFocused: () => true,
  isMinimized: () => false,
  isFullScreen: () => false,
  isMaximized: () => false,
} as unknown as BrowserWindow

const host = {
  window: () => window,
  open: vi.fn<TabsWindow['open']>(),
  show: vi.fn<TabsWindow['show']>(),
  close: vi.fn<TabsWindow['close']>(),
}
const tell = vi.fn<TellEvent>()

/** One that may know of every page, one of some, and one of none. */
const all = runningExtension({ permissions: ['tabs'] })
const some = runningExtension({ host_permissions: ['https://a.com/*'] })
const none = runningExtension()

let tabs: ExtensionTabs
let first: FakePage
let second: FakePage

beforeEach(() => {
  vi.resetAllMocks()
  tabs = new ExtensionTabs(host, tell)
  first = new FakePage(1, 'https://a.com/one')
  first.title = 'One'
  second = new FakePage(2, 'https://b.com/two')
  second.title = 'Two'
  tabs.add(first.contents, first.url)
  tabs.add(second.contents, second.url)
})

afterEach(() => {
  vi.useRealTimers()
})

/** The ids of the tabs a query gives. */
async function found(query: object, extension = all): Promise<unknown[]> {
  const result = await callMethod(tabs.methods, extension, 'tabs.query', query)
  return (result as Array<{ id: number }>).map(({ id }) => id)
}

/** What `extension` was told of an event. */
function told(event: string, extension = all): unknown[] {
  return tell.mock.calls
    .filter(([name]) => name === event)
    .map(([, args]) => args(extension))
    .filter((args) => args !== null)
}

describe('tabs.query', () => {
  it('has the tab used last as the active one, of the one window', async () => {
    expect(await found({ active: true })).toEqual([1])
    second.emit('focus')
    expect(await found({ active: true, currentWindow: true })).toEqual([2])
    expect(await found({ active: false })).toEqual([1])
    expect(await found({ windowId: 7 })).toEqual([1, 2])
    expect(await found({ windowId: 8 })).toEqual([])
    expect(await found({ lastFocusedWindow: true, windowType: 'normal' })).toEqual([1, 2])
    expect(await found({ windowType: 'popup' })).toEqual([])
    expect(told('tabs.onActivated')).toEqual([[{ tabId: 2, windowId: 7 }]])
  })

  it('finds tabs by their addresses, titles and state', async () => {
    second.loading = true
    expect(await found({ url: 'https://a.com/*' })).toEqual([1])
    expect(await found({ url: ['https://a.com/*', '*://b.com/*'] })).toEqual([1, 2])
    expect(await found({ title: 'T*' })).toEqual([2])
    expect(await found({ status: 'loading' })).toEqual([2])
    expect(await found({ index: 0, pinned: false })).toEqual([1])
  })

  it('has the address and title of a page only for an extension that may know them', async () => {
    const known = async (extension: typeof all) =>
      (await callMethod(tabs.methods, extension, 'tabs.query', {})) as Array<{ url?: string }>
    expect((await known(all)).map(({ url }) => url)).toEqual([first.url, second.url])
    expect((await known(some)).map(({ url }) => url)).toEqual([first.url, undefined])
    expect((await known(none)).every((tab) => !('url' in tab || 'title' in tab))).toBe(true)
    expect(await found({ url: '<all_urls>' }, some)).toEqual([1])
    expect(await found({ title: '*' }, none)).toEqual([])
  })
})

describe('what extensions are told of a tab', () => {
  it('is where it goes, to those that may know', () => {
    first.url = 'https://a.com/next'
    first.loading = true
    first.emit('did-navigate')
    first.emit('page-title-updated', {}, 'Next')
    first.loading = false
    first.emit('did-stop-loading')
    const changes = (extension: typeof all) =>
      told('tabs.onUpdated', extension).map((args) => (args as unknown[])[1])
    expect(changes(all)).toEqual([
      { status: 'loading', url: 'https://a.com/next' },
      { title: 'Next' },
      { status: 'complete' },
    ])
    expect(changes(some)).toEqual(changes(all))
    expect(changes(none)).toEqual([{ status: 'loading' }, { status: 'complete' }])
  })

  it('is that it closed, and it is no tab from then on', async () => {
    first.emit('destroyed')
    expect(told('tabs.onRemoved')).toEqual([[1, { windowId: 7, isWindowClosing: false }]])
    expect(await found({})).toEqual([2])
    expect(await found({ active: true })).toEqual([2])
    await expect(callMethod(tabs.methods, all, 'tabs.get', 1)).rejects.toThrow('No tab with id: 1.')
  })
})

describe('tabs.create', () => {
  it('opens a page beside the active tab, which is the active one then', async () => {
    const created = callMethod(tabs.methods, all, 'tabs.create', { url: 'https://c.com' })
    expect(host.open.mock.calls).toEqual([[first, 'https://c.com/', false]])
    tabs.add(new FakePage(3, 'https://c.com/').contents, 'https://c.com/')
    expect(await created).toMatchObject({ id: 3, active: true, url: 'https://c.com/' })
  })

  it('leaves the active tab as it is for one in the background', async () => {
    const created = callMethod(tabs.methods, all, 'tabs.create', {
      url: 'options.html',
      active: false,
    })
    const address = `chrome-extension://${READER}/options.html`
    expect(host.open.mock.calls).toEqual([[first, address, true]])
    tabs.add(new FakePage(3, address).contents, address)
    expect(await created).toMatchObject({ id: 3, active: false })
    expect(await found({ active: true })).toEqual([1])
  })

  it('opens no page but sites and its own', async () => {
    for (const url of [
      'file:///etc/hosts',
      'javascript:alert(1)',
      'chrome://settings/',
      'data:,x',
    ]) {
      await expect(callMethod(tabs.methods, all, 'tabs.create', { url })).rejects.toThrow(
        'The address cannot be opened',
      )
    }
    expect(host.open).not.toHaveBeenCalled()
  })

  it('gives no tab when the page did not open in time', async () => {
    vi.useFakeTimers()
    const created = callMethod(tabs.methods, all, 'tabs.create', { url: 'https://c.com' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await created).toBeUndefined()
  })
})

describe('tabs.update and tabs.remove', () => {
  it('shows, mutes and closes a tab', async () => {
    const updated = await callMethod(tabs.methods, all, 'tabs.update', 2, {
      active: true,
      muted: true,
    })
    expect(updated).toMatchObject({ id: 2, active: true, mutedInfo: { muted: true } })
    expect(host.show.mock.calls).toEqual([[second]])
    await callMethod(tabs.methods, all, 'tabs.remove', [1, 2])
    expect(host.close.mock.calls).toEqual([[first], [second]])
    await expect(callMethod(tabs.methods, all, 'tabs.remove', 9)).rejects.toThrow('No tab')
  })
})

describe('closeAt', () => {
  it('closes the tabs that show the pages of an extension', () => {
    const own = new FakePage(3, `chrome-extension://${READER}/options.html`)
    tabs.add(own.contents, own.url)
    tabs.closeAt(`chrome-extension://${READER}/`)
    expect(host.close.mock.calls).toEqual([[own]])
  })
})
