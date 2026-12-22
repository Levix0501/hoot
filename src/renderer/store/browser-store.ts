import { create } from 'zustand'
import type { PageNote } from '../../shared/browser-page'
import type { PanelFolder } from '../../shared/files'

/**
 * A web page open in a tab of a row of tabs, beside the sessions and files
 * there. Its page runs in a `<webview>` of its own (see `BrowserLayer`),
 * which lasts as long as the tab: switching tabs, moving the tab to another
 * pane or showing another row leaves the page as it is.
 */
export interface BrowserTab {
  /** Its id, which no other browser tab of the window has had. */
  id: string
  /** The row of tabs it is in, by its key in the layouts (see `tabStrip`). */
  strip: string
  /** The folder of that row; `null` for the chats'. */
  folder: PanelFolder | null
  /**
   * The address the page opened at, which its `<webview>` was made with: it
   * stays, as setting another would load that. `null` for a tab opened blank,
   * which has no page until an address is typed in it.
   */
  src: string | null
  /** The page's address now; empty while it has none. */
  url: string
  /** The page's title; empty until it has one. */
  title: string
  /** The address of the page's icon; `null` until it names one. */
  favicon: string | null
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** Why the page could not be shown, while it could not; `null` once it is. */
  failure: string | null
  /** Whether a press on the page picks an element to note rather than reaching it. */
  annotating: boolean
  /** The notes pinned on the page, in their order. */
  notes: readonly PageNote[]
  /** Whether its notes are being sent, which they are only once at a time. */
  sending: boolean
  /**
   * When it was opened or shown last, or hoot opened it again, by a count of
   * those: of the tabs of a row, the one used last is the page hoot's browser
   * commands work with.
   */
  usedAt: number
  /** Whether its page draws while no pane shows it, though no one sees it, for a picture of it. */
  capturing: boolean
}

export interface BrowserState {
  /** The browser tabs, in the order they opened. */
  tabs: readonly BrowserTab[]
  /** The browser tabs a pane shows now, by id: their pages show over their panes (see `BrowserLayer`). */
  shown: readonly string[]
  /** A pane shows a browser tab now, or no longer. */
  setShown(id: string, shown: boolean): void
  /**
   * Opens a browser tab at `url`, or a blank one for `null`, in a row of
   * tabs, of the folder `folder` (`null` for the chats'), and gives its id;
   * where it goes, the layouts say.
   */
  open(strip: string, folder: PanelFolder | null, url: string | null): string
  /** Goes to `url` in a browser tab: a blank one's page opens there. */
  navigate(id: string, url: string): void
  /** Counts a browser tab as used now (see `usedAt`). */
  use(id: string): void
  /** Closes a browser tab, and its page with it. */
  close(id: string): void
  /** Closes the browser tabs of a row of tabs, as of a folder that left Hoot. */
  closeStrip(strip: string): void
  update(
    id: string,
    changes: Partial<Omit<BrowserTab, 'id' | 'strip' | 'folder' | 'src' | 'usedAt'>>,
  ): void
}

let opened = 0
let uses = 0

/** The tabs with `id`'s counted as used now. */
function usedNow(tabs: readonly BrowserTab[], id: string): readonly BrowserTab[] {
  uses += 1
  return tabs.map((tab) => (tab.id === id ? { ...tab, usedAt: uses } : tab))
}

export const useBrowserStore = create<BrowserState>()((set) => ({
  tabs: [],
  shown: [],
  setShown(id, shown) {
    set((state) =>
      state.shown.includes(id) === shown
        ? state
        : shown
          ? { shown: [...state.shown, id], tabs: usedNow(state.tabs, id) }
          : { shown: state.shown.filter((other) => other !== id) },
    )
  },
  use(id) {
    set((state) => ({ tabs: usedNow(state.tabs, id) }))
  },
  open(strip, folder, url) {
    opened += 1
    uses += 1
    const id = String(opened)
    set((state) => ({
      tabs: [
        ...state.tabs,
        {
          id,
          strip,
          folder,
          src: url,
          url: url ?? '',
          title: '',
          favicon: null,
          loading: url !== null,
          canGoBack: false,
          canGoForward: false,
          failure: null,
          annotating: false,
          notes: [],
          sending: false,
          usedAt: uses,
          capturing: false,
        },
      ],
    }))
    return id
  },
  navigate(id, url) {
    if (browserTabOf(id)?.src !== null) {
      void webviewOf(id)
        ?.loadURL(url)
        .catch(() => undefined)
      return
    }
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === id ? { ...tab, src: url, url, loading: true } : tab,
      ),
    }))
  },
  close(id) {
    set((state) => ({ tabs: state.tabs.filter((tab) => tab.id !== id) }))
    slotSizes.delete(id)
  },
  closeStrip(strip) {
    set((state) =>
      state.tabs.some((tab) => tab.strip === strip)
        ? { tabs: state.tabs.filter((tab) => tab.strip !== strip) }
        : state,
    )
  },
  update(id, changes) {
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...changes } : tab)),
    }))
  },
}))

/** A browser tab by its id. */
export function browserTabOf(id: string): BrowserTab | undefined {
  return useBrowserStore.getState().tabs.find((tab) => tab.id === id)
}

/**
 * The browser tab of a row used last (see `usedAt`), which hoot's browser
 * commands work with: none that is blank, which has no page to work with.
 */
export function lastUsedBrowserTab(
  tabs: readonly BrowserTab[],
  strip: string,
): BrowserTab | undefined {
  let last: BrowserTab | undefined
  for (const tab of tabs) {
    if (tab.strip !== strip || tab.src === null) continue
    if (last === undefined || tab.usedAt > last.usedAt) last = tab
  }
  return last
}

/** The ids of the browser tabs of a row, in the order they opened. */
export function browserTabIds(tabs: readonly BrowserTab[], strip: string): string[] {
  return tabs.filter((tab) => tab.strip === strip).map((tab) => tab.id)
}

/** A size in CSS pixels. */
export interface SlotSize {
  width: number
  height: number
}

/**
 * The size of the room each browser tab's page had in its pane when a pane
 * showed it last, by the tab's id: a page no pane shows keeps it, so that it
 * is not laid out again until it shows.
 */
export const slotSizes = new Map<string, SlotSize>()

/** What Hoot uses of Electron's `<webview>` element. */
export interface WebviewElement extends HTMLElement {
  getURL(): string
  getTitle(): string
  isLoading(): boolean
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  stop(): void
  loadURL(url: string): Promise<void>
  send(channel: string, ...args: unknown[]): Promise<void>
  getWebContentsId(): number
}

/** The `<webview>` of each browser tab whose page is ready, by the tab's id. */
const webviews = new Map<string, WebviewElement>()

/** The browser tab whose page takes the keyboard focus once it is ready (see `focusBrowserTab`). */
let focusPending: string | null = null

/** Notes the `<webview>` of a browser tab, once its page is ready; `null` once it goes. */
export function setWebview(id: string, webview: WebviewElement | null): void {
  if (webview === null) {
    webviews.delete(id)
    return
  }
  webviews.set(id, webview)
  if (focusPending !== id) return
  focusPending = null
  // Unless something else took the focus meanwhile, as a terminal clicked in.
  if (document.activeElement === document.body) webview.focus()
}

/** The `<webview>` of a browser tab, once its page is ready. */
export function webviewOf(id: string): WebviewElement | undefined {
  return webviews.get(id)
}

/** The address bar of a browser tab, while a pane shows the tab. */
function addressBarOf(id: string): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(`[data-browser-address="${id}"]`)
}

/** Puts the keyboard focus in a browser tab's address bar, with the address selected, as ⌘L does. */
export function focusAddressBar(id: string): void {
  const input = addressBarOf(id)
  input?.focus()
  input?.select()
}

/**
 * Puts the keyboard focus in a browser tab: in its page, now or once it is
 * ready, or while the tab is blank in its address bar, which keeps what is
 * typed in it already.
 */
export function focusBrowserTab(id: string): void {
  focusPending = null
  if (browserTabOf(id)?.src === null) {
    if (document.activeElement !== addressBarOf(id)) focusAddressBar(id)
    return
  }
  const webview = webviews.get(id)
  if (webview !== undefined) {
    webview.focus()
    return
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  focusPending = id
}

/** The browser tab whose page runs in the web contents `webContentsId`. */
export function browserTabOfContents(webContentsId: number): string | null {
  for (const [id, webview] of webviews) {
    if (webview.getWebContentsId() === webContentsId) return id
  }
  return null
}
