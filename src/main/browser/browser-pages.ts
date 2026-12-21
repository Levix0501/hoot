import { randomUUID } from 'node:crypto'
import { webContents, type NativeImage, type WebContents } from 'electron'
import type {
  BrowserConsoleAnswer,
  BrowserPageAnswer,
  BrowserScreenshotAnswer,
  HootBrowserPage,
} from '../../shared/hoot-cli'
import { pageFailureText } from '../../shared/hoot-cli'
import type { BrowserTabAnswer, BrowserTabRequest } from '../../shared/ipc'
import type { HootBrowser } from '../hoot-cli/hoot-server'
import { savePagePicture } from './browser-tabs'
import { pageWatchOf, type PageWatch } from './page-watches'

/** How long a page is waited for to load: after it, hoot is told it still loads. */
const LOAD_TIMEOUT_MS = 30_000

/** How long the window is waited for to answer. */
const WINDOW_TIMEOUT_MS = 15_000

/** How long a picture of a page is waited for. */
const CAPTURE_TIMEOUT_MS = 10_000

/**
 * How long Hoot waits before it takes a picture of a page again, which had
 * none to give: a page no pane showed yet draws its first only once it is
 * made to draw (see `BrowserTabRequest`).
 */
const CAPTURE_RETRY_MS = 100

/** The most messages of a page's log hoot is given: the last ones. */
const LISTED_MESSAGES = 100

/** A request to the window, before it is given its id. */
type Question = BrowserTabRequest extends infer Request
  ? Request extends BrowserTabRequest
    ? Omit<Request, 'requestId'>
    : never
  : never

/** The page beside a session, as the window found or opened it. */
type Found =
  | {
      ok: true
      contents: WebContents
      watch: PageWatch
      answer: Extract<BrowserTabAnswer, { ok: true }>
    }
  | { ok: false; message: string }

export interface BrowserPagesOptions {
  /** Sends a request to the window; false when there is no window to send it to. */
  send(request: BrowserTabRequest): boolean
  /** The working folder of a session, where pictures of its pages go; `null` when Hoot runs no such session. */
  folderOf(sessionId: string): string | null
}

/**
 * A page's title as hoot gives it: none when it has none, for which
 * Chromium gives its address, with or without the scheme and the slash
 * after the host.
 */
export function pageTitle(title: string, url: string): string {
  const bare = url.replace(/^https?:\/\//, '')
  return title === url || title === bare || title === bare.replace(/\/$/, '') ? '' : title
}

function pageOf(contents: WebContents, watch: PageWatch): HootBrowserPage {
  const url = contents.getURL()
  return {
    url,
    // Not that of the page Chromium shows in its place, which names the host.
    title: watch.failure === null ? pageTitle(contents.getTitle(), url) : '',
    loading: contents.isLoading(),
    failure: watch.failure,
    status: watch.status,
  }
}

/** Settles once the page has loaded, or could not, or `LOAD_TIMEOUT_MS` after it started to. */
function loaded(contents: WebContents, watch: PageWatch): Promise<void> {
  if (contents.isDestroyed() || (watch.started && !contents.isLoading())) return Promise.resolve()
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      contents.off('did-stop-loading', finish)
      contents.off('destroyed', finish)
      resolve()
    }
    const timer = setTimeout(finish, LOAD_TIMEOUT_MS)
    contents.once('did-stop-loading', finish)
    contents.once('destroyed', finish)
  })
}

/** Reloads the page, and settles once it has loaded again, or could not, or after `LOAD_TIMEOUT_MS`. */
function reloaded(contents: WebContents): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      contents.off('did-stop-loading', finish)
      contents.off('destroyed', finish)
      resolve()
    }
    const timer = setTimeout(finish, LOAD_TIMEOUT_MS)
    contents.once('did-stop-loading', finish)
    contents.once('destroyed', finish)
    contents.reload()
  })
}

/** What `promise` settles with, or `null` when it does not in `ms`. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([promise, late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * A picture of the page as it shows now, taken again a moment later while
 * it has none to give; `null` when none came in `CAPTURE_TIMEOUT_MS`.
 */
async function pictureOf(contents: WebContents): Promise<NativeImage | null> {
  const until = Date.now() + CAPTURE_TIMEOUT_MS
  for (;;) {
    const image = await within(
      contents.capturePage().catch(() => null),
      Math.max(0, until - Date.now()),
    )
    if (image !== null && !image.isEmpty()) return image
    if (contents.isDestroyed() || Date.now() + CAPTURE_RETRY_MS >= until) return null
    await new Promise((resolve) => setTimeout(resolve, CAPTURE_RETRY_MS))
  }
}

/**
 * The pages beside the sessions, for hoot's browser commands: the window
 * finds the page beside a session, or opens one there, and makes a page no
 * pane shows draw for a picture of it (see `BrowserTabRequest`); its
 * request goes to the window under an id of its own, and settles with the
 * window's answer under that id, or after a while without one. The rest is
 * done here, with the page's web contents and what Hoot keeps of it (see
 * `watchBrowserPage`).
 */
export class BrowserPages implements HootBrowser {
  private readonly pending = new Map<string, (answer: BrowserTabAnswer) => void>()

  constructor(private readonly options: BrowserPagesOptions) {}

  /** The window's answer to a request; one that is no longer waited for is ignored. */
  answer(requestId: string, answer: BrowserTabAnswer): void {
    this.pending.get(requestId)?.(answer)
  }

  private ask(question: Question): Promise<BrowserTabAnswer> {
    const requestId = randomUUID()
    return new Promise((resolve) => {
      const settle = (answer: BrowserTabAnswer) => {
        clearTimeout(timer)
        this.pending.delete(requestId)
        resolve(answer)
      }
      const timer = setTimeout(
        () => settle({ ok: false, message: "Hoot's window did not answer in time." }),
        WINDOW_TIMEOUT_MS,
      )
      this.pending.set(requestId, settle)
      if (!this.options.send({ ...question, requestId })) {
        settle({ ok: false, message: "Hoot's window is not open." })
      }
    })
  }

  /** The page the window finds or opens for `question`. */
  private async found(question: Question): Promise<Found> {
    const answer = await this.ask(question)
    if (!answer.ok) return answer
    const contents = webContents.fromId(answer.contentsId)
    const watch = pageWatchOf(answer.contentsId)
    if (
      contents === undefined ||
      contents.isDestroyed() ||
      contents.getType() !== 'webview' ||
      watch === undefined
    ) {
      return { ok: false, message: 'The page beside this session was closed.' }
    }
    return { ok: true, contents, watch, answer }
  }

  async page(sessionId: string): Promise<BrowserPageAnswer> {
    const found = await this.found({ kind: 'find', sessionId })
    if (!found.ok) return found
    return { ok: true, page: pageOf(found.contents, found.watch) }
  }

  async open(sessionId: string, url: string): Promise<BrowserPageAnswer> {
    const found = await this.found({ kind: 'open', sessionId, url })
    if (!found.ok) return found
    const { contents, watch, answer } = found
    // A tab already at the address, which could not open it, tries again.
    if (!answer.opened && watch.failure !== null) await reloaded(contents)
    else await loaded(contents, watch)
    return { ok: true, page: pageOf(contents, watch) }
  }

  async reload(sessionId: string): Promise<BrowserPageAnswer> {
    const found = await this.found({ kind: 'find', sessionId })
    if (!found.ok) return found
    await reloaded(found.contents)
    return { ok: true, page: pageOf(found.contents, found.watch) }
  }

  async screenshot(sessionId: string): Promise<BrowserScreenshotAnswer> {
    const folder = this.options.folderOf(sessionId)
    if (folder === null) return { ok: false, message: 'This session is not open in Hoot.' }
    const found = await this.found({ kind: 'find', sessionId })
    if (!found.ok) return found
    const { contents, watch } = found
    await loaded(contents, watch)
    const page = pageOf(contents, watch)
    if (page.failure !== null) return { ok: false, message: pageFailureText(page) }
    const ready = await this.ask({ kind: 'capture', contentsId: contents.id })
    if (!ready.ok) return ready
    try {
      const image = await pictureOf(contents)
      if (image === null || image.isEmpty()) {
        return { ok: false, message: 'Hoot could not take a picture of the page.' }
      }
      // In CSS pixels, as the page lays itself out, rather than the screen's.
      const width = Math.round(ready.width)
      const height = Math.round(ready.height)
      const sized =
        width > 0 && height > 0 && image.getSize().width > width
          ? image.resize({ width, height, quality: 'best' })
          : image
      return { ok: true, path: await savePagePicture(sized, folder) }
    } finally {
      this.options.send({ requestId: randomUUID(), kind: 'release', contentsId: contents.id })
    }
  }

  async console(sessionId: string, all: boolean): Promise<BrowserConsoleAnswer> {
    const found = await this.found({ kind: 'find', sessionId })
    if (!found.ok) return found
    return { ok: true, ...found.watch.log.list(all, LISTED_MESSAGES) }
  }
}
