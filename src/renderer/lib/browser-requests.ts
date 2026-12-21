import type { BrowserTabAnswer, BrowserTabRequest } from '../../shared/ipc'
import { useAppStore } from '../store/app-store'
import {
  browserTabOf,
  lastUsedBrowserTab,
  slotSizes,
  useBrowserStore,
  type WebviewElement,
} from '../store/browser-store'
import { tabStrip } from '../store/session-order'

/** How long a new tab's page is waited for to attach. */
const ATTACH_TIMEOUT_MS = 10_000

/**
 * How long a page no pane shows draws for a picture of it, unless the
 * picture is taken sooner: so that it stops though Hoot's main process never
 * says it was.
 */
const CAPTURE_LIMIT_MS = 15_000

/**
 * The height of a browser tab's toolbar, which a page lies below in its
 * pane, when none shows to measure (see `BrowserToolbar`).
 */
const TOOLBAR_HEIGHT = 40

const NOT_IN_WINDOW = "This session is not open in Hoot's window."

const NO_PAGE =
  'No page is open beside this session. Open one with "hoot browser open <url>", or ⌘-click ' +
  'a link to it in a terminal.'

/** The `<webview>` of a browser tab's page, once it is in the window's page. */
function webviewOf(id: string): WebviewElement | null {
  return document.querySelector<WebviewElement>(`webview[data-browser-id="${CSS.escape(id)}"]`)
}

/** The id of the web contents of a browser tab's page, once its `<webview>` attached. */
function contentsIdOf(id: string): number | null {
  const webview = webviewOf(id)
  if (webview === null) return null
  try {
    return webview.getWebContentsId()
  } catch {
    // Not attached yet.
    return null
  }
}

/** The browser tab whose page runs in the web contents `contentsId`. */
function tabOfContents(contentsId: number): string | null {
  return (
    useBrowserStore.getState().tabs.find((tab) => contentsIdOf(tab.id) === contentsId)?.id ?? null
  )
}

/** The id of the web contents of a browser tab's page once it attaches; `null` when it does not in time, or the tab closes. */
async function attached(id: string): Promise<number | null> {
  const until = Date.now() + ATTACH_TIMEOUT_MS
  for (;;) {
    const contentsId = contentsIdOf(id)
    if (contentsId !== null) return contentsId
    if (browserTabOf(id) === undefined || Date.now() > until) return null
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** The page of a browser tab, as main is told of it: its web contents, and its size in CSS pixels. */
async function pageAnswer(id: string, opened: boolean): Promise<BrowserTabAnswer> {
  const contentsId = await attached(id)
  if (contentsId === null)
    return { ok: false, message: 'The page beside this session did not open.' }
  const { width, height } = webviewOf(id)?.getBoundingClientRect() ?? { width: 0, height: 0 }
  return { ok: true, contentsId, width, height, opened }
}

/**
 * Gives a page opened in pane `paneId`, which the pane does not show, the
 * room it will have when it does: the pane's below its tabs, less the
 * page's toolbar. A page no pane showed yet is laid out at that size.
 */
function keepPaneRoom(id: string, paneId: string): void {
  const body = document
    .querySelector(
      `[data-testid="pane"][data-pane-id="${CSS.escape(paneId)}"] [data-testid="pane-body"]`,
    )
    ?.getBoundingClientRect()
  if (body === undefined || body.width <= 0) return
  const toolbar =
    document.querySelector('[data-testid="browser-toolbar"]')?.getBoundingClientRect().height ??
    TOOLBAR_HEIGHT
  if (body.height > toolbar) slotSizes.set(id, { width: body.width, height: body.height - toolbar })
}

/** How many pictures of each tab's page are being taken, by the tab's id. */
const captures = new Map<string, { count: number; timer: ReturnType<typeof setTimeout> }>()

function stopCapturing(id: string): void {
  const capture = captures.get(id)
  if (capture !== undefined) clearTimeout(capture.timer)
  captures.delete(id)
  if (browserTabOf(id) !== undefined) useBrowserStore.getState().update(id, { capturing: false })
}

/** Has a tab's page draw while no pane shows it, for a picture of it, until `released`. */
function capturing(id: string): void {
  const capture = captures.get(id)
  if (capture !== undefined) clearTimeout(capture.timer)
  captures.set(id, {
    count: (capture?.count ?? 0) + 1,
    timer: setTimeout(() => stopCapturing(id), CAPTURE_LIMIT_MS),
  })
  useBrowserStore.getState().update(id, { capturing: true })
}

/** A picture of a tab's page was taken: it draws no longer for it, unless another is being taken. */
function released(id: string): void {
  const capture = captures.get(id)
  if (capture === undefined) return
  if (capture.count > 1) captures.set(id, { ...capture, count: capture.count - 1 })
  else stopCapturing(id)
}

/** Settles once the window has drawn twice, or a moment later where it does not draw, as while it is hidden. */
function drawn(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 200)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer)
        resolve()
      }),
    )
  })
}

/**
 * The window's answer to a request of hoot's browser commands (see
 * `BrowserTabRequest`); `null` for `release`, which takes none.
 */
export async function answerBrowserTabRequest(
  request: BrowserTabRequest,
): Promise<BrowserTabAnswer | null> {
  switch (request.kind) {
    case 'find': {
      const session = useAppStore.getState().sessions.find((one) => one.id === request.sessionId)
      if (session === undefined) return { ok: false, message: NOT_IN_WINDOW }
      const tab = lastUsedBrowserTab(useBrowserStore.getState().tabs, tabStrip(session))
      return tab === undefined ? { ok: false, message: NO_PAGE } : pageAnswer(tab.id, false)
    }
    case 'open': {
      const placed = useAppStore.getState().openBesideSession(request.sessionId, request.url)
      if (placed === null) return { ok: false, message: NOT_IN_WINDOW }
      if (placed.opened && placed.paneId !== null) keepPaneRoom(placed.id, placed.paneId)
      return pageAnswer(placed.id, placed.opened)
    }
    case 'capture': {
      const id = tabOfContents(request.contentsId)
      if (id === null) return { ok: false, message: 'The page beside this session was closed.' }
      capturing(id)
      await drawn()
      return pageAnswer(id, false)
    }
    case 'release': {
      const id = tabOfContents(request.contentsId)
      if (id !== null) released(id)
      return null
    }
  }
}
