import { beforeEach, describe, expect, it } from 'vitest'
import { lastUsedBrowserTab, useBrowserStore } from './browser-store'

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
})
