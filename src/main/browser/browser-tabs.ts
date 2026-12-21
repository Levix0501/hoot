import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  session,
  type BrowserWindow,
  type NativeImage,
  type Rectangle,
  type WebContents,
} from 'electron'
import { BROWSER_PARTITION, browserKeyOf, isBrowserAddress } from '../../shared/browser'
import type { ViewRect } from '../../shared/browser-page'
import { IpcChannel } from '../../shared/ipc'
import { primaryModifierFor } from '../../shared/shortcuts'
import { GIVEN_MEDIA_FOLDER } from '../issues/issue-media'
import { temporaryFolderOf } from '../session/temporary-folder'
import { watchBrowserPage, watchBrowserRequests } from './page-watches'

/** The permissions a browser tab's page is given: writing text a page's copy button copies. */
const GRANTED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write'])

let sessionSetUp = false

/**
 * Sets up the session the browser tabs' pages run in, once: it gives a page
 * no permission it asks for, such as the camera's or notifications', but
 * the one above, and tells sites it is the Chrome it is built on rather than
 * Electron and Hoot, which some sites would take for another browser. The
 * resources each page could not load go in its log (see `watchBrowserRequests`).
 */
function setUpBrowserSession(): void {
  if (sessionSetUp) return
  sessionSetUp = true
  const browserSession = session.fromPartition(BROWSER_PARTITION)
  watchBrowserRequests(browserSession)
  browserSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(GRANTED_PERMISSIONS.has(permission)),
  )
  browserSession.setPermissionCheckHandler((_contents, permission) =>
    GRANTED_PERMISSIONS.has(permission),
  )
  browserSession.setUserAgent(
    browserSession.getUserAgent().replace(/ (?:Electron|hoot|Hoot)\/\S+/g, ''),
  )
}

/**
 * Lets the main window's page show web pages in browser tabs: `<webview>`s
 * in the browser tabs' session, each with `preload`, Hoot's script that
 * draws notes on the page, and nothing else a page of Hoot's could ask for
 * (a `<webview>` it asks for otherwise does not attach). A page shows only
 * http and https addresses, and a page it opens, as a link with a target or
 * with ⌘ held does, opens in a browser tab of its own. Hoot's session
 * shortcuts, ⌘R and ⌘L pressed while a page has the keyboard focus go to the
 * window instead (see `browserKeyOf`). What hoot's browser commands tell of
 * each page is kept from when it attaches (see `watchBrowserPage`).
 */
export function setUpBrowserTabs(window: BrowserWindow, preload: string): void {
  setUpBrowserSession()
  const host = window.webContents
  host.on('will-attach-webview', (event, webPreferences, params) => {
    if (params.partition !== BROWSER_PARTITION || !isBrowserAddress(params.src ?? '')) {
      event.preventDefault()
      return
    }
    delete params.preload
    Object.assign(webPreferences, {
      preload,
      partition: BROWSER_PARTITION,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      // A page that sets no background shows the one its color scheme
      // gives it, as in a browser, rather than the window behind it.
      transparent: false,
    })
  })
  const modifier = primaryModifierFor(process.platform)
  host.on('did-attach-webview', (_event, guest) => {
    watchBrowserPage(guest)
    guest.setWindowOpenHandler(({ url, disposition }) => {
      if (isBrowserAddress(url) && !host.isDestroyed()) {
        host.send(IpcChannel.browserOpenRequested, guest.id, url, disposition === 'background-tab')
      }
      return { action: 'deny' }
    })
    guest.on('will-navigate', (event) => {
      if (!isBrowserAddress(event.url)) event.preventDefault()
    })
    guest.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      const key = browserKeyOf(input, modifier)
      if (key === null || host.isDestroyed()) return
      event.preventDefault()
      host.send(IpcChannel.browserKey, guest.id, key)
    })
  })
}

/**
 * Whether `contents` are a browser tab's page in the window `host` shows:
 * those of a `<webview>` of its, which the window may take pictures of.
 */
export function isBrowserPageOf(contents: WebContents | undefined, host: WebContents): boolean {
  return (
    contents !== undefined && contents.getType() === 'webview' && contents.hostWebContents === host
  )
}

/** The part of a page's view a picture is taken of: `rect`, in whole pixels, inside the view. */
function pictureRect(rect: ViewRect): Rectangle | null {
  const x = Math.max(0, Math.floor(rect.x))
  const y = Math.max(0, Math.floor(rect.y))
  const width = Math.ceil(rect.x + rect.width) - x
  const height = Math.ceil(rect.y + rect.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/**
 * Takes a picture of the part `rect` of a browser tab's page as it shows now,
 * and saves it as a PNG file in `.hoot/tmp/media` of `folder`, a session's
 * working folder, where its agent is given it. Gives the file's path, or
 * `null` when there is nothing to take a picture of.
 */
export async function saveBrowserPicture(
  page: WebContents,
  rect: ViewRect,
  folder: string,
): Promise<string | null> {
  const area = pictureRect(rect)
  if (area === null) return null
  const image = await page.capturePage(area)
  return image.isEmpty() ? null : savePagePicture(image, folder)
}

/**
 * Saves a picture of a browser tab's page as a PNG file in `.hoot/tmp/media`
 * of `folder`, a session's working folder, where its agent is given it, and
 * gives the file's path.
 */
export async function savePagePicture(image: NativeImage, folder: string): Promise<string> {
  const media = path.join(await temporaryFolderOf(folder), GIVEN_MEDIA_FOLDER)
  await fs.mkdir(media, { recursive: true })
  const file = path.join(media, `browser-${Date.now()}-${randomBytes(3).toString('hex')}.png`)
  await fs.writeFile(file, image.toPNG())
  return file
}
