import type { WebContents } from 'electron'
import { isMissingFile, withFileAddresses } from '../../shared/browser'
import { ConsoleLog, consoleLevel, messageSource } from './console-log'

/** Chromium's error for a load that was stopped or replaced by another, which is no failure. */
const ABORTED = -3

/** What Hoot keeps of a browser tab's page for hoot's browser commands. */
export interface PageWatch {
  /** Whether it started loading a page, as it does once its `<webview>` attaches. */
  started: boolean
  /** Why the page it shows could not be opened, as Chromium says, or that there is no such file; `null` once it opened. */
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
 * what it logs, and which of its resources could not load, from when it
 * starts loading.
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
  guest.on('did-navigate', (_event, url, code, text) => {
    if (isMissingFile(url, code)) watch.failure = 'No such file'
    else watch.status = code >= 400 ? `${code} ${text}`.trim() : null
  })
  guest.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== ABORTED) {
      watch.failure = description || `error ${code}`
    }
  })
  guest.on('console-message', (details) => {
    const level = consoleLevel(details.level)
    if (level !== null) {
      const source = messageSource(withFileAddresses(details.sourceId), details.lineNumber)
      watch.log.add(level, withFileAddresses(details.message), source)
    }
  })
  followFailedRequests(guest, watch.log)
  guest.once('destroyed', () => watches.delete(id))
}

/** An entry of Chromium's log, as its debugger tells of it, of what Hoot reads. */
interface LogEntry {
  source: string
  level: string
  text: string
  url?: string
}

/** Chromium's error for a request that an extension blocked, which is no failure of the page's. */
const BLOCKED = 'net::ERR_BLOCKED_BY_CLIENT'

/**
 * Logs the resources that a page could not load, as Chrome's console does,
 * which Electron does not tell of as it does the page's own messages. They
 * come from Chromium's log, through its debugger: the session's `webRequest`
 * would tell of them too, but any listener of its keeps extensions from
 * blocking requests.
 */
function followFailedRequests(guest: WebContents, log: ConsoleLog): void {
  const chromium = guest.debugger
  chromium.on('message', (_event, method, params: { entry: LogEntry }) => {
    if (method !== 'Log.entryAdded') return
    const { source, level, text, url } = params.entry
    if (source === 'network' && level === 'error' && !text.includes(BLOCKED)) {
      log.add('error', withFileAddresses(text), url === undefined ? null : withFileAddresses(url))
    }
  })
  chromium.attach()
  // The page may be gone meanwhile.
  chromium.sendCommand('Log.enable').catch(() => undefined)
}
