import { create } from 'zustand'
import { withFileAddresses } from '../../shared/browser'
import type { PageNote } from '../../shared/browser-page'
import { folderKey, type PanelFolder } from '../../shared/files'
import { tabStrip } from './session-order'

/**
 * A web page open in a tab of a row of tabs, beside the sessions and files
 * there. Its page runs in a `<webview>` of its own (see `BrowserLayer`),
 * which lasts as long as the tab: switching tabs, moving the tab to another
 * pane or showing another row leaves the page as it is.
 */
export interface BrowserTab {
  /** Its id, which no other browser tab of the window has had. */
  id: string
  /**
   * The folder it was opened for, in whose row of tabs it is (see
   * `tabStrip`), and whose sessions work with its page.
   */
  folder: PanelFolder
  /**
   * The address the page opened at, which its `<webview>` was made with: it
   * stays once the page is there, as setting another would load that. `null`
   * for a tab opened blank, which has no page until an address is typed in it.
   */
  src: string | null
  /** The page's address now, that of a file by `file://` (see `withFileAddresses`); empty while it has none. */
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
   * those: of the tabs of a folder, the one used last is the page hoot's
   * browser commands work with.
   */
  usedAt: number
  /** Whether its page draws while no pane shows it, though no one sees it, for a picture of it. */
  capturing: boolean
  /**
   * The lower corners of the main area's card that its page was at when a pane
   * showed it last: it lies over the card, which does not cut it off there.
   */
  corners: { left: boolean; right: boolean }
}

export interface BrowserState {
  /** The browser tabs, in the order they opened. */
  tabs: readonly BrowserTab[]
  /** The browser tabs a pane shows now, by id: their pages show over their panes (see `BrowserLayer`). */
  shown: readonly string[]
  /** A pane shows a browser tab now, or no longer. */
  setShown(id: string, shown: boolean): void
  /**
   * Opens a browser tab at `url`, or a blank one for `null`, for a folder,
   * and gives its id; where it goes, the layouts say.
   */
  open(folder: PanelFolder, url: string | null): string
  /**
   * Goes to `url` in a browser tab: the page of one without any opens there,
   * as that of a blank one, or of one whose address led to a file to save.
   */
  navigate(id: string, url: string): void
  /** Counts a browser tab as used now (see `usedAt`). */
  use(id: string): void
  /** Closes a browser tab, and its page with it. */
  close(id: string): void
  /** Closes the browser tabs of a folder that left Hoot, by its key (see `folderKey`). */
  closeFolder(key: string): void
  update(id: string, changes: Partial<Omit<BrowserTab, 'id' | 'folder' | 'src' | 'usedAt'>>): void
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
  open(folder, url) {
    opened += 1
    uses += 1
    const id = String(opened)
    set((state) => ({
      tabs: [
        ...state.tabs,
        {
          id,
          folder,
          src: url,
          url: withFileAddresses(url ?? ''),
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
          corners: { left: false, right: false },
        },
      ],
    }))
    return id
  },
  navigate(id, url) {
    const webview = webviewOf(id)
    if (webview !== undefined) {
      void webview.loadURL(url).catch(() => undefined)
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
  closeFolder(key) {
    set((state) =>
      state.tabs.some((tab) => folderKey(tab.folder) === key)
        ? { tabs: state.tabs.filter((tab) => folderKey(tab.folder) !== key) }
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
 * The browser tab of a folder, by its key, used last (see `usedAt`), which
 * hoot's browser commands work with: none that is blank, which has no page
 * to work with.
 */
export function lastUsedBrowserTab(
  tabs: readonly BrowserTab[],
  key: string,
): BrowserTab | undefined {
  let last: BrowserTab | undefined
  for (const tab of tabs) {
    if (folderKey(tab.folder) !== key || tab.src === null) continue
    if (last === undefined || tab.usedAt > last.usedAt) last = tab
  }
  return last
}

/** The ids of the browser tabs of a row, in the order they opened. */
export function browserTabIds(tabs: readonly BrowserTab[], strip: string): string[] {
  return tabs.filter((tab) => tabStrip(tab.folder) === strip).map((tab) => tab.id)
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

/** The id of the web contents of a `<webview>`'s page; `null` until it attached. */
export function contentsIdIn(webview: WebviewElement): number | null {
  try {
    return webview.getWebContentsId()
  } catch {
    return null
  }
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
