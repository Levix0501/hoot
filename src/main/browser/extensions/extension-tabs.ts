import type { BrowserWindow, WebContents } from 'electron'
import { z } from 'zod'
import { isBrowserAddress } from '../../../shared/browser'
import { method, type ApiMethods, type RunningExtension, type TellEvent } from './extension-api'
import { extensionPage, type ExtensionManifest } from './manifest'
import { matchesGlob, matchesUrl } from './match-pattern'

const WINDOW_NONE = -1
const WINDOW_CURRENT = -2

/** How long a page an extension opens is waited for to be in a tab. */
const OPEN_TIMEOUT_MS = 10_000

/** What the window does with its browser tabs for extensions. */
export interface TabsWindow {
  /** The window; `null` while there is none. */
  window(): BrowserWindow | null
  /** Opens a page in a tab beside that of the page `beside`, and shows it unless `background`. */
  open(beside: WebContents, url: string, background: boolean): void
  show(page: WebContents): void
  close(page: WebContents): void
}

/** Whether an extension may know the address and the title of a page. */
function mayKnow({ permissions, hosts }: ExtensionManifest, url: string): boolean {
  return permissions.includes('tabs') || matchesUrl(hosts, url)
}

const tabQuery = z
  .object({
    active: z.boolean().nullish(),
    highlighted: z.boolean().nullish(),
    currentWindow: z.boolean().nullish(),
    lastFocusedWindow: z.boolean().nullish(),
    windowId: z.number().nullish(),
    index: z.number().nullish(),
    url: z.union([z.string(), z.array(z.string())]).nullish(),
    title: z.string().nullish(),
    status: z.string().nullish(),
    audible: z.boolean().nullish(),
    muted: z.boolean().nullish(),
    pinned: z.boolean().nullish(),
    windowType: z.string().nullish(),
  })
  .nullish()

const tabChanges = z.object({
  url: z.string().nullish(),
  active: z.boolean().nullish(),
  highlighted: z.boolean().nullish(),
  muted: z.boolean().nullish(),
})

const newTab = z.object({ url: z.string().nullish(), active: z.boolean().nullish() }).nullish()

const newWindow = z.object({ url: z.union([z.string(), z.array(z.string())]).nullish() }).nullish()

const windowQuery = z.object({ populate: z.boolean().nullish() }).nullish()

const tabId = z.number().nullish()

/** What a page a tab shows is followed for: until the function it gives is called. */
type PageWatcher = (page: WebContents) => void

/**
 * The browser tabs as extensions see them, by `chrome.tabs` and
 * `chrome.windows`: all in one window, Hoot's, where the tab used last is the
 * active one, though panes may show others beside it. A tab has the id of its
 * page's web contents, by which Electron's own methods, such as
 * `chrome.scripting.executeScript`, know it too. What an extension is told of
 * a page's address and title depends on its permissions, as in Chrome.
 */
export class ExtensionTabs {
  /** The pages of the browser tabs, in the order they opened. */
  private readonly pages: WebContents[] = []
  /** The same pages, the one used last at the end. */
  private readonly used: WebContents[] = []
  private readonly icons = new Map<WebContents, string>()
  private readonly watchers: PageWatcher[] = []
  /** The pages extensions opened that are not in a tab yet, by their addresses. */
  private readonly opening: Array<{ url: string; opened(page: WebContents | null): void }> = []

  constructor(
    private readonly host: TabsWindow,
    private readonly tell: TellEvent,
  ) {}

  /** Follows the pages of the browser tabs that open from now on. */
  watch(watcher: PageWatcher): void {
    this.watchers.push(watcher)
  }

  has(id: number): boolean {
    return this.pages.some((page) => page.id === id)
  }

  ids(): number[] {
    return this.pages.map((page) => page.id)
  }

  /** Closes the tabs whose pages' addresses start with `root`. */
  closeAt(root: string): void {
    for (const page of this.pages.filter((one) => one.getURL().startsWith(root))) {
      this.host.close(page)
    }
  }

  /** The page a tab shows, by the tab's id. */
  page(id: number): WebContents {
    const page = this.pages.find((candidate) => candidate.id === id)
    if (page === undefined) throw new Error(`No tab with id: ${id}.`)
    return page
  }

  /** The page of the active tab. */
  active(): WebContents | undefined {
    return this.used.at(-1)
  }

  /** The page of the tab `id`, or without one, of the active tab. */
  private pageOr(id: number | null | undefined): WebContents {
    const page = typeof id === 'number' ? this.page(id) : this.active()
    if (page === undefined) throw new Error('No tab is open.')
    return page
  }

  /** The user goes to a tab: it is the active one from now on. */
  use(page: WebContents): void {
    if (page === this.active() || !this.pages.includes(page)) return
    this.used.splice(this.used.indexOf(page), 1)
    this.used.push(page)
    this.tell('tabs.onActivated', () => [{ tabId: page.id, windowId: this.windowId() }])
  }

  /** A browser tab opened with the page `page`, at the address `url`. */
  add(page: WebContents, url: string): void {
    this.pages.push(page)
    // It is the active one once the user goes to it, unless it is the only one.
    this.used.unshift(page)
    const { id } = page
    this.tell('tabs.onCreated', ({ manifest }) => [this.info(page, manifest)])

    /** Tells of a change: of what tells the page itself, only those who may know that. */
    const changed = (changes: Record<string, unknown>, ofPage: Record<string, unknown> = {}) =>
      this.tell('tabs.onUpdated', ({ manifest }) => {
        const known = mayKnow(manifest, page.getURL()) ? { ...changes, ...ofPage } : changes
        return Object.keys(known).length === 0 ? null : [id, known, this.info(page, manifest)]
      })
    let last = ''
    const navigated = () => {
      const now = page.getURL()
      changed({ status: 'loading' }, now === last ? {} : { url: now })
      last = now
    }
    page.on('did-navigate', () => {
      this.icons.delete(page)
      navigated()
    })
    page.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (!isMainFrame) return
      navigated()
      if (!page.isLoading()) changed({ status: 'complete' })
    })
    page.on('did-stop-loading', () => changed({ status: 'complete' }))
    page.on('page-title-updated', (_event, title) => changed({}, { title }))
    page.on('page-favicon-updated', (_event, icons) => {
      const icon = icons[0]
      if (icon === undefined) return
      this.icons.set(page, icon)
      changed({}, { favIconUrl: icon })
    })
    page.on('audio-state-changed', ({ audible }) => changed({ audible }))
    page.on('focus', () => this.use(page))
    page.once('destroyed', () => {
      this.pages.splice(this.pages.indexOf(page), 1)
      this.used.splice(this.used.indexOf(page), 1)
      this.icons.delete(page)
      this.tell('tabs.onRemoved', () => [id, { windowId: this.windowId(), isWindowClosing: false }])
    })
    for (const watcher of this.watchers) watcher(page)

    const asked = this.opening.findIndex((candidate) => candidate.url === url)
    if (asked !== -1) this.opening.splice(asked, 1)[0]!.opened(page)
  }

  /** The window got the focus, or lost it. */
  windowFocused(focused: boolean): void {
    this.tell('windows.onFocusChanged', () => [focused ? this.windowId() : WINDOW_NONE])
  }

  private windowId(): number {
    return this.host.window()?.id ?? WINDOW_NONE
  }

  /** A tab as an extension with `manifest` is told of it. */
  info(page: WebContents, manifest: ExtensionManifest): Record<string, unknown> {
    const active = page === this.active()
    const url = page.getURL()
    return {
      id: page.id,
      index: this.pages.indexOf(page),
      windowId: this.windowId(),
      active,
      highlighted: active,
      selected: active,
      pinned: false,
      incognito: false,
      discarded: false,
      autoDiscardable: true,
      frozen: false,
      groupId: -1,
      status: page.isLoading() ? 'loading' : 'complete',
      audible: page.isCurrentlyAudible(),
      mutedInfo: { muted: page.isAudioMuted() },
      ...(mayKnow(manifest, url) && {
        url,
        title: page.getTitle(),
        ...(this.icons.has(page) && { favIconUrl: this.icons.get(page) }),
      }),
    }
  }

  /** The tabs `chrome.tabs.query` gives an extension. */
  private found(manifest: ExtensionManifest, query: z.output<typeof tabQuery>): unknown[] {
    const { url, title, ...rest } = query ?? {}
    const windowId = this.windowId()
    // There is one window, which is the current one too.
    const here = (rest.windowId ?? WINDOW_CURRENT) === WINDOW_CURRENT || rest.windowId === windowId
    const elsewhere =
      rest.currentWindow === false ||
      rest.lastFocusedWindow === false ||
      (rest.windowType ?? 'normal') !== 'normal'
    if (!here || elsewhere) return []
    return this.pages.flatMap((page) => {
      const tab = this.info(page, manifest)
      const asked =
        (url == null || (typeof tab.url === 'string' && matchesUrl([url].flat(), tab.url))) &&
        (title == null || (typeof tab.title === 'string' && matchesGlob(title, tab.title))) &&
        (rest.muted == null || rest.muted === page.isAudioMuted()) &&
        (['active', 'highlighted', 'index', 'status', 'audible', 'pinned'] as const).every(
          (key) => rest[key] == null || rest[key] === tab[key],
        )
      return asked ? [tab] : []
    })
  }

  /** The window as an extension is told of it. */
  private windowInfo(
    { manifest }: RunningExtension,
    id: number,
    query: z.output<typeof windowQuery>,
  ): Record<string, unknown> {
    const window = this.host.window()
    if (window === null || (id !== WINDOW_CURRENT && id !== window.id)) {
      throw new Error(`No window with id: ${id}.`)
    }
    const { x, y, width, height } = window.getBounds()
    return {
      id: window.id,
      focused: window.isFocused(),
      left: x,
      top: y,
      width,
      height,
      incognito: false,
      type: 'normal',
      state: window.isMinimized()
        ? 'minimized'
        : window.isFullScreen()
          ? 'fullscreen'
          : window.isMaximized()
            ? 'maximized'
            : 'normal',
      alwaysOnTop: false,
      ...(query?.populate && { tabs: this.pages.map((page) => this.info(page, manifest)) }),
    }
  }

  /** The address an extension names: a site's, or that of one of its own pages. */
  private address({ id }: RunningExtension, url: string): string {
    const own = extensionPage(id, url)
    const address = URL.canParse(url) ? new URL(url).href : own
    if (address === null || !(isBrowserAddress(address) || address === own)) {
      throw new Error(`The address cannot be opened: ${url}`)
    }
    return address
  }

  /** Opens a page for an extension in a tab, and gives the page; `null` when it did not open in time. */
  openFor(
    extension: RunningExtension,
    url: string,
    background: boolean,
  ): Promise<WebContents | null> {
    const beside = this.pageOr(null)
    const address = this.address(extension, url)
    return new Promise((resolve) => {
      const opening = {
        url: address,
        opened: (page: WebContents | null) => {
          clearTimeout(timer)
          if (page !== null && !background) this.use(page)
          resolve(page)
        },
      }
      const timer = setTimeout(() => {
        this.opening.splice(this.opening.indexOf(opening), 1)
        resolve(null)
      }, OPEN_TIMEOUT_MS)
      this.opening.push(opening)
      this.host.open(beside, address, background)
    })
  }

  readonly methods: ApiMethods = {
    'tabs.query': method([tabQuery], ({ extension }, [query]) =>
      this.found(extension.manifest, query),
    ),
    'tabs.get': method([z.number()], ({ extension }, [id]) =>
      this.info(this.page(id), extension.manifest),
    ),
    'tabs.getCurrent': ({ extension, page }) =>
      page !== null && this.pages.includes(page) ? this.info(page, extension.manifest) : undefined,
    'tabs.create': method([newTab], async ({ extension }, [asked]) => {
      const page = await this.openFor(
        extension,
        asked?.url ?? 'about:blank',
        asked?.active === false,
      )
      return page === null ? undefined : this.info(page, extension.manifest)
    }),
    // With the tab's id, or without it for the active tab.
    'tabs.update': (caller, args) => {
      const [id, changes] = typeof args[0] === 'number' ? args : [undefined, args[0]]
      return this.update(caller, [id, changes])
    },
    'tabs.remove': method([z.union([z.number(), z.array(z.number())])], (_caller, [ids]) => {
      for (const id of [ids].flat()) this.host.close(this.page(id))
    }),
    'tabs.reload': (_caller, args) => {
      const [id, options] = typeof args[0] === 'number' ? args : [undefined, args.at(-1)]
      const page = this.pageOr(id as number | undefined)
      const { bypassCache } = (options ?? {}) as { bypassCache?: unknown }
      if (bypassCache === true) page.reloadIgnoringCache()
      else page.reload()
    },
    'tabs.goBack': method([tabId], (_caller, [id]) => this.pageOr(id).navigationHistory.goBack()),
    'tabs.goForward': method([tabId], (_caller, [id]) =>
      this.pageOr(id).navigationHistory.goForward(),
    ),
    'windows.get': method([z.number(), windowQuery], ({ extension }, [id, query]) =>
      this.windowInfo(extension, id, query),
    ),
    'windows.getCurrent': method([windowQuery], ({ extension }, [query]) =>
      this.windowInfo(extension, WINDOW_CURRENT, query),
    ),
    'windows.getLastFocused': method([windowQuery], ({ extension }, [query]) =>
      this.windowInfo(extension, WINDOW_CURRENT, query),
    ),
    'windows.getAll': method([windowQuery], ({ extension }, [query]) =>
      this.host.window() === null ? [] : [this.windowInfo(extension, WINDOW_CURRENT, query)],
    ),
    // Hoot has one window: a new one's pages open in tabs of it.
    'windows.create': method([newWindow], async ({ extension }, [asked]) => {
      await Promise.all([asked?.url ?? []].flat().map((url) => this.openFor(extension, url, false)))
      return this.windowInfo(extension, WINDOW_CURRENT, { populate: true })
    }),
    // The window is the user's to move, size and close.
    'windows.update': method([z.number()], ({ extension }, [id]) =>
      this.windowInfo(extension, id, null),
    ),
    'windows.remove': () => {
      throw new Error("Hoot's window is not an extension's to close.")
    },
  }

  private readonly update = method([tabId, tabChanges], async ({ extension }, [id, changes]) => {
    const page = this.pageOr(id)
    if (changes.muted != null) page.setAudioMuted(changes.muted)
    if (changes.active || changes.highlighted) {
      this.host.show(page)
      this.use(page)
    }
    if (changes.url != null) {
      void page.loadURL(this.address(extension, changes.url)).catch(() => undefined)
    }
    return this.info(page, extension.manifest)
  })
}
