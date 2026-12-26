import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { EXTENSION_NAMESPACES, type ApiReply } from '../shared/extension-apis'
import { installApis, type ApiBridge } from './install-apis'

type Hear = (name: string, args: unknown[]) => void

/** What Chromium has of an event. */
function nativeEvent() {
  const listeners = new Set<(...args: unknown[]) => void>()
  return {
    addListener: (listener: () => void) => listeners.add(listener),
    removeListener: (listener: () => void) => listeners.delete(listener),
    tell: (...args: unknown[]) => listeners.forEach((listener) => listener(...args)),
  }
}

/**
 * Runs `installApis` as Electron does: by its text, in another world, where
 * it has nothing of this file. Gives that world's `chrome`, and what it sent.
 */
function install({
  permissions = [],
  manifest = {},
  chrome = {},
  page = true,
}: {
  permissions?: string[]
  manifest?: object
  chrome?: object
  page?: boolean
} = {}) {
  let hear: Hear | null = null
  const call = vi.fn<(name: string, args: unknown[]) => Promise<ApiReply>>(async () => ({
    ok: true,
    value: 'answer',
  }))
  const bridge = {
    call,
    listen: vi.fn<ApiBridge['listen']>(),
    onEvent: (listener: Hear) => {
      hear = listener
    },
    rulesReady: vi.fn<() => void>(),
  }
  const reported: unknown[] = []
  const world = vm.createContext({
    chrome: {
      runtime: { getManifest: () => ({ permissions, ...manifest }), id: 'own' },
      ...chrome,
    },
    browser: { runtime: {} },
    reportError: (error: unknown) => reported.push(error),
    crypto,
    console,
    ...(page && { document: {} }),
  })
  vm.runInContext(`(${installApis.toString()})`, world)(EXTENSION_NAMESPACES, bridge)
  // oxlint-disable-next-line typescript/no-explicit-any
  const { chrome: own, browser } = world as Record<string, any>
  const tell: Hear = (name, args) => hear!(name, args)
  return { chrome: own, browser, bridge, call, tell, reported }
}

const sendMessage = () => undefined

const failing = () => {
  throw new Error('broken')
}

describe('installApis', () => {
  it('adds what its permissions give an extension, beside what is there', () => {
    const { chrome, browser } = install({
      permissions: ['cookies'],
      chrome: { tabs: { sendMessage } },
    })
    expect(chrome.tabs.query).toBeTypeOf('function')
    expect(chrome.tabs.sendMessage).toBe(sendMessage)
    expect(chrome.tabs.TAB_ID_NONE).toBe(-1)
    expect(chrome.cookies.getAll).toBeTypeOf('function')
    expect(chrome.history).toBeUndefined()
    expect(chrome.runtime.id).toBe('own')
    expect(browser.tabs.query).toBe(chrome.tabs.query)
  })

  it('has the main process answer a method, called with what can be sent', async () => {
    const { chrome, call } = install()
    const query = { active: true, url: undefined, done: () => undefined, deep: { list: [1, null] } }
    expect(await chrome.tabs.query(query)).toBe('answer')
    expect(call.mock.calls).toEqual([['tabs.query', [{ active: true, deep: { list: [1, null] } }]]])
    call.mockResolvedValueOnce({ ok: false, message: 'No tab with id: 1.' })
    await expect(chrome.tabs.get(1)).rejects.toThrow('No tab with id: 1.')
  })

  it('calls back instead, with why it failed as lastError as long as that runs', async () => {
    const { chrome, call } = install()
    const last = () => chrome.runtime.lastError?.message
    const answered = await new Promise((resolve) =>
      chrome.tabs.get(1, (tab: unknown) => resolve([tab, last()])),
    )
    expect(answered).toEqual(['answer', undefined])
    call.mockResolvedValueOnce({ ok: false, message: 'No tab with id: 1.' })
    const failed = await new Promise((resolve) =>
      chrome.tabs.get(1, (tab: unknown) => resolve([tab, last()])),
    )
    expect(failed).toEqual([undefined, 'No tab with id: 1.'])
    await vi.waitFor(() => expect('lastError' in chrome.runtime).toBe(false))
  })

  it('answers by itself what has nothing behind it, and says why it cannot do the rest', async () => {
    const { chrome, call } = install({ permissions: ['bookmarks', 'privacy'] })
    expect(await chrome.bookmarks.search('x')).toEqual([])
    await expect(chrome.bookmarks.create({})).rejects.toThrow('There are no bookmarks here.')
    expect(await chrome.privacy.websites.doNotTrackEnabled.get({})).toEqual({
      value: false,
      levelOfControl: 'not_controllable',
    })
    expect(call).not.toHaveBeenCalled()
  })

  it("gives a menu item's id at once, one of its own when the extension has none", () => {
    const { chrome, call } = install({ permissions: ['contextMenus'] })
    expect(chrome.contextMenus.create({ id: 'read', title: 'Read' })).toBe('read')
    const id = chrome.contextMenus.create({ title: 'Read' })
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(call.mock.calls.map(([, args]) => args)).toEqual([
      [{ id: 'read', title: 'Read' }],
      [{ id, title: 'Read' }],
    ])
  })

  it('tells of events, as long as something listens', () => {
    const { chrome, bridge, tell, reported } = install()
    const { onUpdated } = chrome.tabs
    const listener = vi.fn<(...args: unknown[]) => void>()
    onUpdated.addListener(failing)
    onUpdated.addListener(listener)
    tell('tabs.onUpdated', [1, { status: 'complete' }])
    tell('tabs.onRemoved', [1])
    expect(listener.mock.calls).toEqual([[1, { status: 'complete' }]])
    expect(reported).toHaveLength(1)
    onUpdated.removeListener(failing)
    expect(onUpdated.hasListener(listener)).toBe(true)
    onUpdated.removeListener(listener)
    expect(onUpdated.hasListeners()).toBe(false)
    tell('tabs.onUpdated', [2, {}])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(bridge.listen.mock.calls).toEqual([
      ['tabs.onUpdated', true],
      ['tabs.onUpdated', false],
    ])
  })

  it('tells of what changes in the storage, that of Chromium too', () => {
    const onChanged = nativeEvent()
    const { chrome, tell } = install({
      permissions: ['storage'],
      chrome: { storage: { onChanged } },
    })
    const listener = vi.fn<(...args: unknown[]) => void>()
    chrome.storage.onChanged.addListener(listener)
    onChanged.tell({ a: {} }, 'local')
    tell('storage.onChanged', [{ b: {} }, 'sync'])
    expect(listener.mock.calls).toEqual([
      [{ a: {} }, 'local'],
      [{ b: {} }, 'sync'],
    ])
    chrome.storage.onChanged.removeListener(listener)
    onChanged.tell({ a: {} }, 'local')
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('turns on the blocking rules an extension comes with as it is installed', () => {
    const declarativeNetRequest = {
      getDynamicRules: async () => [],
      updateEnabledRulesets: vi.fn<(options: object) => Promise<void>>(async () => undefined),
    }
    const { tell } = install({
      manifest: {
        declarative_net_request: {
          rule_resources: [
            { id: 'ads', enabled: true },
            { id: 'more', enabled: false },
          ],
        },
      },
      chrome: { declarativeNetRequest },
      page: false,
    })
    tell('runtime.onStartup', [])
    expect(declarativeNetRequest.updateEnabledRulesets).not.toHaveBeenCalled()
    tell('runtime.onInstalled', [{ reason: 'install' }])
    expect(declarativeNetRequest.updateEnabledRulesets.mock.calls).toEqual([
      [{ enableRulesetIds: ['ads'] }],
    ])
  })

  it('says that the rules are in effect once its service worker can read them', async () => {
    const read = Promise.withResolvers<unknown>()
    const chrome = {
      declarativeNetRequest: {
        getDynamicRules: () => read.promise,
        updateEnabledRulesets: vi.fn<() => void>(),
      },
    }
    const worker = install({ chrome, page: false })
    const page = install({ chrome })
    await Promise.resolve()
    expect(worker.bridge.rulesReady).not.toHaveBeenCalled()
    read.resolve([])
    await vi.waitFor(() => expect(worker.bridge.rulesReady).toHaveBeenCalledTimes(1))
    expect(page.bridge.rulesReady).not.toHaveBeenCalled()
  })

  it('leaves a page that has no `chrome` of the extension as it is', () => {
    const { chrome } = install({ chrome: { runtime: undefined } })
    expect(Object.keys(chrome)).toEqual(['runtime'])
  })
})
