import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  browserTabOf,
  lastUsedBrowserTab,
  setWebview,
  useBrowserStore,
  type WebviewElement,
} from './browser-store'

const folder = { projectRoot: '/work/gamma', worktreePath: null }

beforeEach(() => {
  useBrowserStore.setState({ tabs: [], shown: [] })
})

/** The tab of a row hoot's browser commands work with, by its address. */
const last = (strip: string) =>
  lastUsedBrowserTab(useBrowserStore.getState().tabs, strip)?.url ?? null

describe('the browser tab hoot works with', () => {
  it('is the one of its row opened, shown or used last', () => {
    const store = useBrowserStore.getState()
    expect(last('/work/gamma')).toBeNull()
    const first = store.open('/work/gamma', folder, 'http://localhost:5173/')
    const second = store.open('/work/gamma', folder, 'http://localhost:6006/')
    store.open('/work/hotel', { projectRoot: '/work/hotel', worktreePath: null }, 'http://x/')
    expect(last('/work/gamma')).toBe('http://localhost:6006/')
    store.setShown(first, true)
    expect(last('/work/gamma')).toBe('http://localhost:5173/')
    // Showing it no longer does not change it, nor does showing it again while shown.
    store.setShown(first, false)
    store.setShown(second, true)
    store.setShown(second, true)
    expect(last('/work/gamma')).toBe('http://localhost:6006/')
    store.use(first)
    expect(last('/work/gamma')).toBe('http://localhost:5173/')
    expect(last('/work/hotel')).toBe('http://x/')
    store.close(first)
    expect(last('/work/gamma')).toBe('http://localhost:6006/')
  })

  it('is none that is blank, until an address is typed in it', () => {
    const store = useBrowserStore.getState()
    const blank = store.open('/work/gamma', folder, null)
    expect(last('/work/gamma')).toBeNull()
    store.open('/work/gamma', folder, 'http://localhost:5173/')
    store.use(blank)
    expect(last('/work/gamma')).toBe('http://localhost:5173/')
    store.navigate(blank, 'http://localhost:6006/')
    expect(last('/work/gamma')).toBe('http://localhost:6006/')
  })
})

describe('going to an address in a browser tab', () => {
  it("opens a blank one's page there, and has a page it shows load it", () => {
    const store = useBrowserStore.getState()
    const id = store.open('/work/gamma', folder, null)
    expect(browserTabOf(id)).toMatchObject({ src: null, url: '', loading: false })
    store.navigate(id, 'http://localhost:5173/')
    const opened = { src: 'http://localhost:5173/', url: 'http://localhost:5173/', loading: true }
    expect(browserTabOf(id)).toMatchObject(opened)

    const loadURL = vi.fn<(url: string) => Promise<void>>(async () => {})
    setWebview(id, { loadURL } as unknown as WebviewElement)
    store.navigate(id, 'http://localhost:6006/')
    setWebview(id, null)
    expect(loadURL).toHaveBeenCalledExactlyOnceWith('http://localhost:6006/')
    // The address its page was made with stays: another would load once more.
    expect(browserTabOf(id)).toMatchObject(opened)
  })
})
