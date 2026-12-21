import type { Session, WebContents } from 'electron'
import {
  ConsoleLog,
  consoleLevel,
  failedRequestText,
  failedResponseText,
  messageSource,
} from './console-log'

/** Chromium's error for a load that was stopped or replaced by another, which is no failure. */
const ABORTED = -3

/** What Hoot keeps of a browser tab's page for hoot's browser commands. */
export interface PageWatch {
  /** Whether it started loading a page, as it does once its `<webview>` attaches. */
  started: boolean
  /** Why the page it shows could not be opened, as Chromium says; `null` once it opened. */
  failure: string | null
  /** The HTTP status the server answered the page with, such as `404 Not Found`, when that is an error. */
  status: string | null
  /** What the page logged since it loaded. */
  log: ConsoleLog
}

/** The pages of the browser tabs, by the ids of their web contents. */
const watches = new Map<number, PageWatch>()

/** What Hoot keeps of the browser tab's page that runs in the web contents `contentsId`. */
export function pageWatchOf(contentsId: number): PageWatch | undefined {
  return watches.get(contentsId)
}

/**
 * Keeps what hoot's browser commands tell of a browser tab's page, `guest`,
 * from when its `<webview>` attaches: whether the page it shows opened, and
 * what it logs, from when it starts loading.
 */
export function watchBrowserPage(guest: WebContents): void {
  const { id } = guest
  const watch: PageWatch = {
    // Its first page starts loading as it attaches.
    started: guest.isLoading(),
    failure: null,
    status: null,
    log: new ConsoleLog(),
  }
  watches.set(id, watch)
  guest.on('did-start-loading', () => {
    watch.started = true
  })
  guest.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return
    watch.failure = null
    watch.status = null
    watch.log.clear()
  })
  guest.on('did-navigate', (_event, _url, code, text) => {
    watch.status = code >= 400 ? `${code} ${text}`.trim() : null
  })
  guest.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== ABORTED) {
      watch.failure = description || `error ${code}`
    }
  })
  guest.on('console-message', (details) => {
    const level = consoleLevel(details.level)
    if (level !== null) {
      watch.log.add(level, details.message, messageSource(details.sourceId, details.lineNumber))
    }
  })
  guest.once('destroyed', () => watches.delete(id))
}

/**
 * Logs, for the browser tabs' pages in `browserSession`, the resources each
 * could not load, as Chrome's console does, which Electron does not tell of
 * as it does the page's own messages: those the server answered with an
 * error status, and those that failed, but for those stopped or replaced.
 */
export function watchBrowserRequests(browserSession: Session): void {
  browserSession.webRequest.onCompleted((details) => {
    if (details.statusCode < 400 || details.webContentsId === undefined) return
    watches
      .get(details.webContentsId)
      ?.log.add('error', failedResponseText(details.statusCode), details.url)
  })
  browserSession.webRequest.onErrorOccurred((details) => {
    if (details.error === 'net::ERR_ABORTED' || details.webContentsId === undefined) return
    watches
      .get(details.webContentsId)
      ?.log.add('error', failedRequestText(details.error), details.url)
  })
}
