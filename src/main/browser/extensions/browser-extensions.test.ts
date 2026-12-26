import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ServiceWorkerMain, Session, WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionButton } from '../../../shared/browser-extensions'
import type { Language } from '../../../shared/i18n/languages'
import {
  EXTENSION_NAMESPACES,
  ExtensionMessage,
  type ApiReply,
} from '../../../shared/extension-apis'
import { removeTestFolder } from '../../test-support'
import type { BrowserExtensions as Extensions } from './browser-extensions'
import type { AgentsToAsk } from './extension-agents'
import { BLOCKER, FakePage, READER } from './test-support'

/** Tells of new web contents, as Electron's `app` does. */
const app = vi.hoisted(() => ({ on: vi.fn<(event: string, listener: unknown) => void>() }))
vi.mock('electron', () => ({
  app,
  nativeImage: { createFromPath: () => ({}) },
  Notification: class {
    on() {}
    show() {}
    close() {}
  },
  webFrameMain: {},
}))

const { BrowserExtensions } = await import('./browser-extensions')

/** The extension that comes with Hoot. */
const OWN = 'bcdefghijklmnopabcdefghijklmnopa'

let root: string
let session: ReturnType<typeof fakeSession>
let extensions: Extensions
let buttons: ExtensionButton[]
let language: Language
const askAgent = vi.fn<AgentsToAsk['ask']>(async (_agentId, text) => `Answer to: ${text}`)

beforeEach(() => {
  vi.clearAllMocks()
  language = 'en'
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-extensions-')))
  session = fakeSession()
})

afterEach(async () => {
  await removeTestFolder(root)
})

/** A session that runs the extensions it is given, whose folders' names are their ids. */
function fakeSession() {
  const running = new Set<string>()
  return Object.assign(new EventEmitter(), {
    running,
    registerPreloadScript: vi.fn<() => void>(),
    cookies: new EventEmitter(),
    serviceWorkers: Object.assign(new EventEmitter(), {
      startWorkerForScope: vi.fn<(scope: string) => Promise<ServiceWorkerMain>>(),
      getWorkerFromVersionID: vi.fn<(id: number) => ServiceWorkerMain | undefined>(),
    }),
    extensions: {
      loadExtension: vi.fn<(folder: string) => Promise<{ id: string }>>(async (folder) => {
        const id = path.basename(folder)
        running.add(id)
        return { id }
      }),
      removeExtension: vi.fn<(id: string) => void>((id) => running.delete(id)),
    },
  })
}

/** Runs the extensions that are on, as Hoot does once it started. */
async function start(): Promise<void> {
  buttons = []
  const nothing = vi.fn<() => void>()
  extensions = new BrowserExtensions({
    session: session as unknown as Session,
    folder: path.join(root, 'on'),
    ownFolder: path.join(root, 'own'),
    chromeFolder: path.join(root, 'chrome'),
    preload: '/preload.cjs',
    chromeVersion: '152.0.7899.12',
    language: () => language,
    agents: { list: async () => [], ask: askAgent },
    tabs: { window: () => null, open: nothing, show: nothing, close: nothing },
    buttonsChanged: (shown) => {
      buttons = shown
    },
  })
  await extensions.ready()
}

/** Puts an extension in Chrome. */
function install(id: string, name: string, version = '1.0', manifest: object = {}): void {
  const folder = path.join(root, 'chrome', 'Default', 'Extensions', id, `${version}_0`)
  fs.mkdirSync(path.join(folder, '_metadata'), { recursive: true })
  fs.writeFileSync(
    path.join(folder, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, name, version, action: {}, ...manifest }),
  )
  fs.writeFileSync(path.join(folder, 'script.js'), `${version}`)
}

/** Has the extension that comes with Hoot be in this version, in English and Chinese. */
function comeWith(version: string): void {
  const folder = path.join(root, 'own', OWN)
  fs.rmSync(folder, { recursive: true, force: true })
  for (const [locale, name] of [
    ['en', 'Translate'],
    ['zh_CN', '翻译'],
  ] as const) {
    fs.mkdirSync(path.join(folder, '_locales', locale), { recursive: true })
    fs.writeFileSync(
      path.join(folder, '_locales', locale, 'messages.json'),
      JSON.stringify({ name: { message: name } }),
    )
  }
  fs.writeFileSync(
    path.join(folder, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: '__MSG_name__',
      default_locale: 'en',
      version,
      action: {},
      permissions: ['hoot'],
    }),
  )
  fs.writeFileSync(path.join(folder, 'script.js'), version)
}

const copyOf = (id: string) => path.join(root, 'on', id)

/** What the script of a copy says. */
const script = (id = READER) => fs.readFileSync(path.join(copyOf(id), 'script.js'), 'utf8')

/** Calls a method as the page at `url` does, in contents of the extensions' session. */
async function callFrom(url: string, name: string, ...args: unknown[]): Promise<ApiReply> {
  const handlers = new Map<string, (event: object, ...given: unknown[]) => unknown>()
  const contents = Object.assign(new FakePage(9, url), {
    session,
    ipc: { handle: (channel: string, handler: never) => handlers.set(channel, handler) },
  })
  for (const [event, listener] of app.on.mock.calls) {
    if (event === 'web-contents-created') {
      ;(listener as (event: object, contents: WebContents) => void)({}, contents.contents)
    }
  }
  const answer = handlers.get(ExtensionMessage.call)!
  return (await answer({ senderFrame: { url } }, name, args)) as ApiReply
}

/** What a call is answered that an extension may not make. */
const refused = (name: string) => ({ ok: false, message: `chrome.${name} is not available.` })

describe('turning extensions on and off', () => {
  it('lists those in Chrome by name, with which are on', async () => {
    install(READER, 'Reader')
    install(BLOCKER, 'Blocker')
    await start()
    await extensions.turn(READER, true)
    expect(await extensions.list()).toEqual([
      { id: BLOCKER, name: 'Blocker', own: false, icon: null, on: false },
      { id: READER, name: 'Reader', own: false, icon: null, on: true },
    ])
  })

  it('lists those that are being turned on, or start with Hoot, as on', async () => {
    install(READER, 'Reader')
    await start()
    const turned = extensions.turn(READER, true)
    expect((await extensions.list()).map(({ on }) => on)).toEqual([true])
    await turned
    session = fakeSession()
    void start()
    expect((await extensions.list()).map(({ on }) => on)).toEqual([true])
  })

  it("runs a copy, and leaves Chrome's as it is", async () => {
    install(READER, 'Reader')
    await start()
    expect(await extensions.turn(READER, true)).toEqual({ ok: true })
    expect(session.extensions.loadExtension.mock.calls[0]![0]).toBe(copyOf(READER))
    expect(fs.readdirSync(copyOf(READER)).toSorted()).toEqual(['manifest.json', 'script.js'])
    expect(extensions.has(`chrome-extension://${READER}/popup.html`)).toBe(true)
    await vi.waitFor(() => expect(buttons.map(({ name }) => name)).toEqual(['Reader']))
    const own = path.join(root, 'chrome', 'Default', 'Extensions', READER, '1.0_0')
    expect(fs.existsSync(path.join(own, '_metadata'))).toBe(true)
  })

  it('takes the copy away once it is off, and keeps what the extension keeps', async () => {
    install(READER, 'Reader', '1.0', { permissions: ['storage'] })
    await start()
    const page = `chrome-extension://${READER}/popup.html`
    await extensions.turn(READER, true)
    await callFrom(page, 'storage.sync.set', { theme: 'dark' })
    expect(await extensions.turn(READER, false)).toEqual({ ok: true })
    expect(session.running.size).toBe(0)
    expect(fs.existsSync(copyOf(READER))).toBe(false)
    expect(extensions.has(page)).toBe(false)
    await vi.waitFor(() => expect(buttons).toEqual([]))
    await extensions.turn(READER, true)
    expect(await callFrom(page, 'storage.sync.get')).toEqual({ ok: true, value: { theme: 'dark' } })
  })

  it('takes the version in Chrome as it is turned on again', async () => {
    install(READER, 'Reader')
    await start()
    await extensions.turn(READER, true)
    install(READER, 'Reader', '1.1')
    expect(script()).toBe('1.0')
    await extensions.turn(READER, false)
    await extensions.turn(READER, true)
    expect(script()).toBe('1.1')
  })

  it('says why one does not run, and leaves nothing of it', async () => {
    install(READER, 'Reader')
    await start()
    const fail = (reason: string) =>
      session.extensions.loadExtension.mockRejectedValueOnce(
        new Error(`Loading extension at ${copyOf(READER)} failed with: ${reason}`),
      )
    fail('Manifest is not valid')
    expect(await extensions.turn(READER, true)).toEqual({
      ok: false,
      message: 'Manifest is not valid',
    })
    expect(fs.existsSync(copyOf(READER))).toBe(false)
    expect((await extensions.list()).map(({ on }) => on)).toEqual([false])
    fail('This extension requires Chromium version 155 or greater.')
    expect(await extensions.turn(READER, true)).toEqual({
      ok: false,
      message: 'It needs Chrome 155 or newer. Hoot’s browser is Chrome 152.',
    })
    expect(await extensions.turn(BLOCKER, true)).toEqual({
      ok: false,
      message: 'It is no longer in Chrome.',
    })
  })

  it('turns one after the other, and each once', async () => {
    install(READER, 'Reader')
    await start()
    await Promise.all([true, true, false, true].map((on) => extensions.turn(READER, on)))
    expect(session.extensions.loadExtension).toHaveBeenCalledTimes(2)
    expect([...session.running]).toEqual([READER])
  })
})

describe('an extension that comes with Hoot', () => {
  const page = `chrome-extension://${OWN}/popup.html`
  const question = { id: 'q1', agentId: 'a1', text: 'Hello' }

  it('is listed before those in Chrome, and off until the user turns it on', async () => {
    install(BLOCKER, 'Blocker')
    comeWith('0.6.0.1')
    await start()
    expect(await extensions.list()).toEqual([
      { id: OWN, name: 'Translate', own: true, icon: null, on: false },
      { id: BLOCKER, name: 'Blocker', own: false, icon: null, on: false },
    ])
    expect(session.extensions.loadExtension).not.toHaveBeenCalled()
    expect(await extensions.turn(OWN, true)).toEqual({ ok: true })
    expect(session.extensions.loadExtension.mock.calls[0]![0]).toBe(copyOf(OWN))
    expect((await extensions.list()).map(({ on }) => on)).toEqual([true, false])
    await extensions.turn(OWN, false)
    expect(fs.existsSync(copyOf(OWN))).toBe(false)
    expect(fs.existsSync(path.join(root, 'own', OWN, 'manifest.json'))).toBe(true)
    expect((await extensions.list()).map(({ on }) => on)).toEqual([false, false])
  })

  it('is the one of the Hoot that runs, once it was turned on', async () => {
    comeWith('0.6.0.1')
    await start()
    await extensions.turn(OWN, true)
    comeWith('0.7.0.2')
    session = fakeSession()
    await start()
    expect([...session.running]).toEqual([OWN])
    expect(script(OWN)).toBe('0.7.0.2')
    // As it is while it stays in its version, and in a Hoot that comes without it.
    fs.writeFileSync(path.join(copyOf(OWN), 'script.js'), 'copied')
    session = fakeSession()
    await start()
    expect(script(OWN)).toBe('copied')
    fs.rmSync(path.join(root, 'own'), { recursive: true })
    session = fakeSession()
    await start()
    expect([...session.running]).toEqual([OWN])
  })

  it("asks the user's agents, which no other extension does, whatever its manifest says", async () => {
    comeWith('0.6.0.1')
    install(READER, 'Reader', '1.0', { permissions: ['hoot'] })
    await start()
    await extensions.turn(OWN, true)
    await extensions.turn(READER, true)
    expect(await callFrom(page, 'hoot.ask', question)).toEqual({
      ok: true,
      value: 'Answer to: Hello',
    })
    const theirs = `chrome-extension://${READER}/popup.html`
    expect(await callFrom(theirs, 'hoot.ask', question)).toEqual(refused('hoot.ask'))
    expect(await callFrom(theirs, 'permissions.getAll')).toEqual({
      ok: true,
      value: { permissions: [], origins: [] },
    })
    expect(askAgent).toHaveBeenCalledTimes(1)
  })

  it('has what it asked stopped as it is turned off', async () => {
    comeWith('0.6.0.1')
    await start()
    await extensions.turn(OWN, true)
    askAgent.mockImplementationOnce(
      (_agentId, _text, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Stopped.')))
        }),
    )
    const answer = callFrom(page, 'hoot.ask', question)
    await vi.waitFor(() => expect(askAgent).toHaveBeenCalled())
    await extensions.turn(OWN, false)
    expect(await answer).toEqual({ ok: false, message: 'Stopped.' })
  })

  it('goes by the name it has in the language Hoot shows in', async () => {
    comeWith('0.6.0.1')
    await start()
    await extensions.turn(OWN, true)
    expect(extensions.shownButtons().map(({ name }) => name)).toEqual(['Translate'])
    language = 'zh-CN'
    await extensions.languageChanged()
    expect(extensions.shownButtons().map(({ name }) => name)).toEqual(['翻译'])
    expect((await extensions.list()).map(({ name }) => name)).toEqual(['翻译'])
    await vi.waitFor(() => expect(buttons.map(({ name }) => name)).toEqual(['翻译']))
  })
})

describe('starting', () => {
  it('runs those that were on, whatever became of them in Chrome', async () => {
    install(READER, 'Reader')
    await start()
    await extensions.turn(READER, true)
    fs.rmSync(path.join(root, 'chrome'), { recursive: true })
    session = fakeSession()
    await start()
    expect([...session.running]).toEqual([READER])
    expect(extensions.shownButtons().map(({ name }) => name)).toEqual(['Reader'])
    expect((await extensions.list()).map(({ on }) => on)).toEqual([true])
  })

  it('leaves out a copy that is not whole, as one that was being taken away', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    fs.mkdirSync(copyOf(READER), { recursive: true })
    fs.writeFileSync(path.join(copyOf(READER), 'script.js'), '')
    await start()
    expect(session.extensions.loadExtension).not.toHaveBeenCalled()
    expect(extensions.shownButtons()).toEqual([])
  })
})

describe('what extensions call', () => {
  const page = `chrome-extension://${READER}/popup.html`

  const has = (asked: object) => callFrom(page, 'permissions.contains', asked)

  it('is answered, every method there is', async () => {
    const permissions = EXTENSION_NAMESPACES.flatMap((namespace) => namespace.permissions ?? [])
    install(READER, 'Reader', '1.0', { permissions: [...new Set(permissions)] })
    // One of Hoot's own, as no other has all there is.
    fs.cpSync(
      path.join(root, 'chrome', 'Default', 'Extensions', READER, '1.0_0'),
      path.join(root, 'own', READER),
      { recursive: true },
    )
    await start()
    await extensions.turn(READER, true)
    const missing: string[] = []
    for (const { path: namespace, methods = [] } of EXTENSION_NAMESPACES) {
      for (const name of methods) {
        const reply = await callFrom(page, `${namespace}.${name}`)
        if (!reply.ok && reply.message.endsWith('is not available.')) {
          missing.push(`${namespace}.${name}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('is answered as far as its permissions go, and only to an extension that is on', async () => {
    install(READER, 'Reader', '1.0', { permissions: ['storage'] })
    await start()
    expect(await callFrom(page, 'storage.sync.get')).toEqual(refused('storage.sync.get'))
    await extensions.turn(READER, true)
    expect(await callFrom(page, 'storage.sync.get')).toEqual({ ok: true, value: {} })
    expect(await callFrom(page, 'cookies.getAll', {})).toEqual(refused('cookies.getAll'))
    expect(await callFrom(page, 'constructor')).toEqual(refused('constructor'))
    const site = `https://example.com/?chrome-extension://${READER}/`
    expect(await callFrom(site, 'storage.sync.get')).toEqual(refused('storage.sync.get'))
  })

  it('says which permissions it has', async () => {
    install(READER, 'Reader', '1.0', {
      permissions: ['storage'],
      host_permissions: ['*://*.example.com/*'],
    })
    await start()
    await extensions.turn(READER, true)
    expect(await has({ permissions: ['storage'] })).toEqual({ ok: true, value: true })
    expect(await has({ permissions: ['tabs'] })).toEqual({ ok: true, value: false })
    expect(await has({ origins: ['https://a.example.com/*'] })).toEqual({ ok: true, value: true })
    expect(await has({ origins: ['<all_urls>'] })).toEqual({ ok: true, value: false })
  })
})

describe('the page that opens from a button', () => {
  it('is the one of the press, once', async () => {
    install(READER, 'Reader', '1.0', { action: { default_popup: 'popup.html' } })
    await start()
    await extensions.turn(READER, true)
    const tab = new FakePage(1, 'https://example.com/')
    extensions.addTab(tab.contents, tab.url)
    const url = `chrome-extension://${READER}/popup.html`
    expect(extensions.popupOpens(url)).toBeNull()
    expect(extensions.press(READER, 1)).toBe(url)
    expect(extensions.popupOpens(`chrome-extension://${READER}/options.html`)).toBeNull()
    expect(extensions.popupOpens(url)).toBe(tab)
    expect(extensions.popupOpens(url)).toBeNull()
    expect(extensions.press(READER, 2)).toBeNull()
    expect(extensions.press(BLOCKER, 1)).toBeNull()
  })
})
