import fs from 'node:fs/promises'
import path from 'node:path'
import type { MenuItemConstructorOptions, Session, WebContents } from 'electron'
import { z } from 'zod'
import type {
  BrowserExtension,
  ExtensionButton,
  TurnExtensionResult,
} from '../../../shared/browser-extensions'
import type { Language } from '../../../shared/i18n/languages'
import { messages } from '../../../shared/i18n/messages'
import { ExtensionAgents, HOOT_PERMISSION, type AgentsToAsk } from './extension-agents'
import { method, type ApiMethods, type TellEvent } from './extension-api'
import { ExtensionBridge } from './extension-bridge'
import { ExtensionButtons } from './extension-buttons'
import { ExtensionCookies } from './extension-cookies'
import { ExtensionData } from './extension-data'
import { ExtensionMenus, type MenuTarget } from './extension-menus'
import { ExtensionNavigation } from './extension-navigation'
import { ExtensionNotifications } from './extension-notifications'
import { ExtensionSync } from './extension-sync'
import { ExtensionTabs, type TabsWindow } from './extension-tabs'
import { copyExtension, extensionsOfChrome, extensionsOfHoot } from './chrome-library'
import { extensionPage, iconIn, manifestIn, type ExtensionManifest } from './manifest'
import { coversPattern } from './match-pattern'

/** How long the rules of an extension that blocks requests are waited for: pages load without them after it. */
const RULES_TIMEOUT_MS = 5_000

export interface BrowserExtensionsOptions {
  /** The session the browser tabs' pages run in. */
  session: Session
  /** Where Hoot keeps its copies of the extensions that are on, and what they keep in it. */
  folder: string
  /** The folder of the extensions that come with Hoot, each in a folder named by its id. */
  ownFolder: string
  /** Where Google Chrome keeps its profiles, whose extensions can be turned on. */
  chromeFolder: string
  /** The script that puts what Electron lacks of `chrome` in their pages and service workers. */
  preload: string
  /** The version of Chrome that Electron is built on. */
  chromeVersion: string
  language(): Language
  /** The agents that the extensions that come with Hoot ask. */
  agents: AgentsToAsk
  tabs: TabsWindow
  /** The buttons are others now, or look different. */
  buttonsChanged(buttons: ExtensionButton[]): void
}

const asked = z
  .object({ permissions: z.array(z.string()).nullish(), origins: z.array(z.string()).nullish() })
  .nullish()

/** Whether an extension's manifest gives it all the permissions `asked` has: Hoot gives no more. */
function hasPermissions(
  { permissions, hosts }: ExtensionManifest,
  wanted: z.output<typeof asked>,
): boolean {
  return (
    (wanted?.permissions ?? []).every((permission) => permissions.includes(permission)) &&
    (wanted?.origins ?? []).every((origin) => hosts.some((host) => coversPattern(host, origin)))
  )
}

/** What an extension is told as it runs in a version for the first time, after `before` if there was one. */
function installed(before: string | undefined): object {
  return before === undefined
    ? { reason: 'install' }
    : { reason: 'update', previousVersion: before }
}

/** Why an extension does not run, from the error of Electron's, without the path of its copy. */
function failure(error: unknown, chromeVersion: string): string {
  const message = error instanceof Error ? error.message : String(error)
  const reason = /^Loading extension at .* failed with: (.+)$/s.exec(message)?.[1] ?? message
  const needed = /^This extension requires Chromium version (\S+) or greater/.exec(reason)?.[1]
  return needed === undefined
    ? reason
    : messages().browser.extensions.needsNewer(needed, chromeVersion.split('.')[0]!)
}

/** Whether an extension blocks requests by rules, which its service worker says are in effect. */
function blocksByRules({ permissions, worker }: ExtensionManifest): boolean {
  return worker && permissions.some((permission) => permission.startsWith('declarativeNetRequest'))
}

/**
 * The extensions that Hoot's browser tabs run, which the user turns on from
 * those that come with Hoot and those they have in Google Chrome. One that is
 * on runs from a copy of Hoot's in a folder named by its id: Chrome's stays as
 * it is until it is turned off and on again, whatever becomes of it there, and
 * one that comes with Hoot is the one of the Hoot that runs. What it keeps
 * stays when it is turned off.
 *
 * Electron runs an extension's code, and has what it needs in pages; the rest
 * of what Chrome gives extensions, such as buttons, tabs and menus, Hoot
 * adds (see `ExtensionBridge`).
 */
export class BrowserExtensions {
  private readonly data: ExtensionData
  private readonly bridge: ExtensionBridge
  private readonly tabs: ExtensionTabs
  private readonly buttons: ExtensionButtons
  private readonly menus: ExtensionMenus
  private readonly notifications: ExtensionNotifications
  private readonly agents: ExtensionAgents
  private readonly methods: ApiMethods
  /** The folders of the extensions that come with Hoot, by their ids. */
  private own: ReadonlyMap<string, string> = new Map()
  /** The end of what turns extensions on and off, which happens one after the other. */
  private turning: Promise<unknown>
  /** Whether the window is about to be told of the buttons. */
  private telling = false
  /** The page that opens from the button pressed last, until it does, and that of the button's tab. */
  private popup: { url: string; page: WebContents } | null = null

  constructor(private readonly options: BrowserExtensionsOptions) {
    const { session, folder, preload } = options
    const tell: TellEvent = (name, args, only) => this.bridge.tell(name, args, only)
    this.bridge = new ExtensionBridge(session, preload, () => this.methods)
    this.data = new ExtensionData(folder)
    this.tabs = new ExtensionTabs(options.tabs, tell)
    this.buttons = new ExtensionButtons(this.tabs, this.data, tell, () => this.buttonsChanged())
    this.menus = new ExtensionMenus(this.tabs, this.data, tell)
    this.notifications = new ExtensionNotifications(tell)
    this.agents = new ExtensionAgents(options.agents, () => options.language(), tell)
    this.methods = {
      ...this.tabs.methods,
      ...this.buttons.methods,
      ...this.menus.methods,
      ...this.notifications.methods,
      ...this.agents.methods,
      ...new ExtensionNavigation(this.tabs, tell).methods,
      ...new ExtensionCookies(session, tell, () => this.tabs.ids()).methods,
      ...new ExtensionSync(this.data, tell).methods,
      ...this.ownMethods,
    }
    this.turning = this.runAll()
  }

  private readonly ownMethods: ApiMethods = {
    'runtime.openOptionsPage': async ({ extension }) => {
      const page = extensionPage(extension.id, extension.manifest.options)
      if (page === null) throw new Error('Could not create an options page.')
      await this.tabs.openFor(extension, page, false)
    },
    'permissions.contains': method([asked], ({ extension }, [wanted]) =>
      hasPermissions(extension.manifest, wanted),
    ),
    'permissions.request': method([asked], ({ extension }, [wanted]) =>
      hasPermissions(extension.manifest, wanted),
    ),
    'permissions.getAll': ({ extension }) => ({
      permissions: extension.manifest.permissions,
      origins: extension.manifest.hosts,
    }),
    'commands.getAll': ({ extension }) =>
      extension.manifest.commands.map((command) => ({ ...command, shortcut: '' })),
  }

  /** Runs the extensions that are on, as Hoot starts. */
  private async runAll(): Promise<void> {
    const { folder, ownFolder } = this.options
    this.own = await extensionsOfHoot(ownFolder)
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => [])
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async ({ name: id }) => {
          try {
            await this.renew(id)
            await this.run(id)
          } catch (error) {
            console.error(`Could not run the browser extension ${id}:`, error)
          }
        }),
    )
  }

  /** Copies an extension that is on again where it came with another Hoot than the one that runs. */
  private async renew(id: string): Promise<void> {
    const source = this.own.get(id)
    if (source === undefined) return
    const copy = path.join(this.options.folder, id)
    const [now, before] = await Promise.all([this.manifestOf(source), this.manifestOf(copy)])
    // One without a manifest was being taken away as Hoot quit.
    if (now === null || before === null || now.version === before.version) return
    await copyExtension(source, copy)
  }

  private manifestOf(folder: string): Promise<ExtensionManifest | null> {
    return manifestIn(folder, this.options.language())
  }

  /** Runs Hoot's copy of an extension, and settles once it does, its rules included. */
  private async run(id: string): Promise<void> {
    const { session } = this.options
    const folder = path.join(this.options.folder, id)
    const read = await this.manifestOf(folder)
    if (read === null) throw new Error(`There is no extension in ${folder}.`)
    const permissions = this.own.has(id)
      ? read.permissions
      : read.permissions.filter((permission) => permission !== HOOT_PERMISSION)
    const manifest = { ...read, permissions }
    const extension = { id, folder, url: `chrome-extension://${id}/`, manifest }
    const { version, worker } = manifest
    const before = this.data.get(id, 'version')
    // It sets these again as it is told that it was installed, or updated.
    if (before !== version) this.data.set(id, { menus: [], button: {} })
    this.bridge.add(extension)
    await this.buttons.add(extension)
    const rules = blocksByRules(manifest) ? this.bridge.rulesReady(id) : null
    try {
      const loaded = await session.extensions.loadExtension(folder, { allowFileAccess: false })
      if (loaded.id !== id) {
        session.extensions.removeExtension(loaded.id)
        throw new Error(`The extension in ${folder} is ${loaded.id}.`)
      }
    } catch (error) {
      this.forget(id)
      throw error
    }
    this.data.set(id, { version })
    this.buttonsChanged()
    if (worker) {
      const [event, args]: [string, unknown[]] =
        before === version
          ? ['runtime.onStartup', []]
          : ['runtime.onInstalled', [installed(before)]]
      void this.bridge.tellWorker(extension, event, args)
    }
    if (rules === null) return
    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      rules,
      new Promise((resolve) => {
        timer = setTimeout(resolve, RULES_TIMEOUT_MS)
      }),
    ])
    clearTimeout(timer)
  }

  /** An extension runs no longer. */
  private forget(id: string): void {
    this.bridge.remove(id)
    this.buttons.remove(id)
    this.notifications.remove(id)
    this.agents.remove(id)
    this.buttonsChanged()
  }

  /** Tells the window of the buttons, once for all that changes in a moment. */
  private buttonsChanged(): void {
    if (this.telling) return
    this.telling = true
    setImmediate(() => {
      this.telling = false
      this.options.buttonsChanged(this.buttons.list())
    })
  }

  /** Settles once the extensions that are on run, so that pages load with them. */
  async ready(): Promise<void> {
    await this.turning
  }

  /** The buttons of the extensions that are on, by name. */
  shownButtons(): ExtensionButton[] {
    return this.buttons.list()
  }

  /**
   * The extensions there are to run, by name: first those that come with
   * Hoot, then those that are on, and those the user has in Chrome.
   */
  async list(): Promise<BrowserExtension[]> {
    // Those being turned on or off count as they will be.
    await this.turning
    const folders = await extensionsOfChrome(this.options.chromeFolder)
    for (const [id, folder] of this.own) folders.set(id, folder)
    for (const { id, folder } of this.bridge.all()) folders.set(id, folder)
    const listed = await Promise.all(
      [...folders].map(async ([id, folder]): Promise<BrowserExtension | null> => {
        const manifest = await this.manifestOf(folder)
        if (manifest === null) return null
        const icon = await iconIn(folder, manifest.icon)
        return { id, name: manifest.name, own: this.own.has(id), icon, on: this.bridge.has(id) }
      }),
    )
    return listed
      .filter((extension) => extension !== null)
      .toSorted((a, b) => Number(b.own) - Number(a.own) || a.name.localeCompare(b.name))
  }

  /** Hoot shows in another language now: the names of the extensions that are on do too. */
  async languageChanged(): Promise<void> {
    await this.turning
    await Promise.all(
      this.bridge.all().map(async (extension) => {
        const manifest = await this.manifestOf(extension.folder)
        if (manifest === null) return
        extension.manifest = { ...extension.manifest, name: manifest.name }
      }),
    )
    this.buttonsChanged()
    this.agents.languageChanged()
  }

  /** Turns an extension on, from a copy of Hoot's own or the one in Chrome, or off. */
  turn(id: string, on: boolean): Promise<TurnExtensionResult> {
    const turned = this.turning.then(async (): Promise<TurnExtensionResult> => {
      try {
        if (on !== this.bridge.has(id)) await (on ? this.turnOn(id) : this.turnOff(id))
        return { ok: true }
      } catch (error) {
        return { ok: false, message: failure(error, this.options.chromeVersion) }
      }
    })
    this.turning = turned
    return turned
  }

  private async turnOn(id: string): Promise<void> {
    const source = this.own.get(id) ?? (await extensionsOfChrome(this.options.chromeFolder)).get(id)
    if (source === undefined) throw new Error(messages().browser.extensions.gone)
    const copy = path.join(this.options.folder, id)
    try {
      await copyExtension(source, copy)
      await this.run(id)
    } catch (error) {
      await fs.rm(copy, { recursive: true, force: true })
      throw error
    }
  }

  private async turnOff(id: string): Promise<void> {
    const copy = path.join(this.options.folder, id)
    // First what says that it is on, should Hoot quit meanwhile.
    await fs.rm(path.join(copy, 'manifest.json'), { force: true })
    this.tabs.closeAt(`chrome-extension://${id}/`)
    this.options.session.extensions.removeExtension(id)
    this.forget(id)
    await fs.rm(copy, { recursive: true, force: true })
  }

  /** Whether a browser tab may show the page at `url`, one of an extension that is on. */
  has(url: string): boolean {
    return this.bridge.extensionAt(url) !== undefined
  }

  /** Whether the pages at two addresses are of one extension that is on. */
  isOfOne(url: string, other: string): boolean {
    const extension = this.bridge.extensionAt(url)
    return extension !== undefined && extension === this.bridge.extensionAt(other)
  }

  /** A browser tab opened with the page `page`, at the address `url`. */
  addTab(page: WebContents, url: string): void {
    this.tabs.add(page, url)
  }

  /** The window got the focus, or lost it. */
  windowFocused(focused: boolean): void {
    this.tabs.windowFocused(focused)
  }

  /**
   * The user pressed the button of an extension in the toolbar of the tab
   * whose page runs in the web contents `contentsId`: gives the address of
   * the page that opens from it, if any, for the window to show.
   */
  press(id: string, contentsId: number): string | null {
    if (!this.tabs.has(contentsId)) return null
    const page = this.tabs.page(contentsId)
    const url = this.buttons.press(id, page)
    this.popup = url === null ? null : { url, page }
    return url
  }

  /**
   * The window shows a page at `url`: gives the page of the tab whose button
   * was pressed for it, once for each press; `null` when none was.
   */
  popupOpens(url: string): WebContents | null {
    if (this.popup?.url !== url) return null
    const { page } = this.popup
    this.popup = null
    return page
  }

  /** What the extensions add to the menu of a page, pressed at `target`. */
  menuItems(page: WebContents, target: MenuTarget): MenuItemConstructorOptions[] {
    return this.menus.template(this.bridge.all(), page, target)
  }
}
