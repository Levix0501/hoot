import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  browserTabIds,
  browserTabOf,
  lastUsedBrowserTab,
  setWebview,
  useBrowserStore,
  type WebviewElement,
} from './browser-store'

const folder = { projectRoot: '/work/gamma', worktreePath: null }
const worktree = { projectRoot: '/work/gamma', worktreePath: '/trees/gamma/one' }

beforeEach(() => {
  useBrowserStore.setState({ tabs: [], shown: [] })
})

/** The tab of a folder, by its key, hoot's browser commands work with, by its address. */
const last = (key: string) => lastUsedBrowserTab(useBrowserStore.getState().tabs, key)?.url ?? null

describe('the browser tab hoot works with', () => {
  it('is the one of its folder opened, shown or used last', () => {
    const store = useBrowserStore.getState()
    expect(last('/work/gamma')).toBeNull()
    const first = store.open(folder, 'http://localhost:5173/')
    const second = store.open(folder, 'http://localhost:6006/')
    store.open({ projectRoot: '/work/hotel', worktreePath: null }, 'http://x/')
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
    const blank = store.open(folder, null)
    expect(last('/work/gamma')).toBeNull()
    store.open(folder, 'http://localhost:5173/')
    store.use(blank)
    expect(last('/work/gamma')).toBe('http://localhost:5173/')
    store.navigate(blank, 'http://localhost:6006/')
    expect(last('/work/gamma')).toBe('http://localhost:6006/')
  })
})

const row = (strip: string) => browserTabIds(useBrowserStore.getState().tabs, strip)

describe("a project's browser tabs", () => {
  it('are each in the row of the folder it was opened for, a worktree apart from the project', () => {
    const store = useBrowserStore.getState()
    const own = store.open(folder, 'http://localhost:5173/')
    const theirs = store.open(worktree, 'http://localhost:6006/')
    expect(row('/work/gamma')).toEqual([own])
    expect(row('/trees/gamma/one')).toEqual([theirs])
    expect(last('/work/gamma')).toBe('http://localhost:5173/')
    expect(last('/trees/gamma/one')).toBe('http://localhost:6006/')
    store.closeFolder('/trees/gamma/one')
    expect(row('/trees/gamma/one')).toEqual([])
    expect(row('/work/gamma')).toEqual([own])
  })
})

describe('going to an address in a browser tab', () => {
  it("opens a blank one's page there, and has a page it shows load it", () => {
    const store = useBrowserStore.getState()
    const id = store.open(folder, null)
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
