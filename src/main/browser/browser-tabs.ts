import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  app,
  Menu,
  session,
  type BrowserWindow,
  type NativeImage,
  type Session,
  type WebContents,
} from 'electron'
import {
  BROWSER_PARTITION,
  browserKeyOf,
  isBrowserAddress,
  isDevToolsKey,
} from '../../shared/browser'
import type { PopupRequest } from '../../shared/browser-extensions'
import { IpcChannel } from '../../shared/ipc'
import { primaryModifierFor } from '../../shared/shortcuts'
import { GIVEN_MEDIA_FOLDER } from '../issues/issue-media'
import { temporaryFolderOf } from '../session/temporary-folder'
import type { BrowserExtensions } from './extensions/browser-extensions'
import { pageMenu } from './page-menu'
import { watchBrowserPage } from './page-watches'

/** The permissions a browser tab's page is given: writing text a page's copy button copies. */
const GRANTED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write'])

let browserSession: Session | null = null

/**
 * The session the browser tabs' pages run in, set up once: it gives a page
 * no permission it asks for, such as the camera's or notifications', but
 * the one above, and tells sites it is the Chrome it is built on rather than
 * Electron and Hoot, which some sites would take for another browser. Nothing
 * may listen to its requests with `webRequest`: a listener keeps the user's
 * extensions from blocking them.
 */
export function browserTabsSession(): Session {
  if (browserSession !== null) return browserSession
  browserSession = session.fromPartition(BROWSER_PARTITION)
  browserSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(GRANTED_PERMISSIONS.has(permission)),
  )
  browserSession.setPermissionCheckHandler((_contents, permission) =>
    GRANTED_PERMISSIONS.has(permission),
  )
  const userAgent = browserSession.getUserAgent().replace(/ (?:Electron|hoot|Hoot)\/\S+/g, '')
  browserSession.setUserAgent(userAgent)
  // The service workers of sites and extensions have the app's, whatever their session's is.
  app.userAgentFallback = userAgent
  return browserSession
}

/** A `<webview>` as it attaches. */
interface Attaching {
  /** The address of its page. */
  url: string
  /** The page of the tab whose extension's button it opens from; `null` for a tab's own. */
  popupOf: WebContents | null
}

/**
 * Lets the main window's page show web pages in browser tabs: `<webview>`s
 * in the browser tabs' session, each with `preload`, Hoot's script that
 * draws notes on the page, and nothing else a page of Hoot's could ask for
 * (a `<webview>` it asks for otherwise does not attach). A page shows only
 * http and https addresses, and those of the extensions that are on; and a
 * page it opens, as a link with a target or with ⌘ held does, opens in a
 * browser tab of its own. Hoot's session shortcuts, ⌘R and ⌘L pressed while a
 * page has the keyboard focus go to the window instead (see `browserKeyOf`).
 * What hoot's browser commands tell of each page is kept from when it
 * attaches (see `watchBrowserPage`).
 *
 * The page that opens from the button of an extension in a tab's toolbar is
 * a `<webview>` too, which stays on the extension's pages, tells the window
 * the size its content takes, and closes on Escape.
 */
export function setUpBrowserTabs(
  window: BrowserWindow,
  preload: string,
  browserExtensions: () => BrowserExtensions,
): void {
  const host = window.webContents
  const send = (channel: string, ...args: unknown[]) => {
    if (!host.isDestroyed()) host.send(channel, ...args)
  }
  let attaching: Attaching = { url: '', popupOf: null }
  host.on('will-attach-webview', (event, webPreferences, params) => {
    const extensions = browserExtensions()
    const url = params.src ?? ''
    const popupOf = extensions.popupOpens(url)
    if (params.partition !== BROWSER_PARTITION || !(isBrowserAddress(url) || extensions.has(url))) {
      event.preventDefault()
      return
    }
    attaching = { url, popupOf }
    delete params.preload
    Object.assign(webPreferences, {
      preload: popupOf === null ? preload : undefined,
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
      enablePreferredSizeMode: popupOf !== null,
    })
  })
  const modifier = primaryModifierFor(process.platform)
  // It comes right after the event above, of the same `<webview>`.
  host.on('did-attach-webview', (_attached, guest) => {
    const extensions = browserExtensions()
    const { url: address, popupOf } = attaching
    const tabId = (popupOf ?? guest).id
    guest.setWindowOpenHandler(({ url, disposition }) => {
      if (isBrowserAddress(url) || extensions.isOfOne(guest.getURL(), url)) {
        send(IpcChannel.browserOpenRequested, tabId, url, disposition === 'background-tab')
      }
      return { action: 'deny' }
    })
    guest.on('will-navigate', (event) => {
      const stays =
        popupOf === null
          ? isBrowserAddress(event.url) || extensions.has(event.url)
          : extensions.isOfOne(guest.getURL(), event.url)
      if (!stays) event.preventDefault()
    })
    guest.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      const key = browserKeyOf(input, modifier)
      if (key !== null) send(IpcChannel.browserKey, tabId, key)
      else if (isDevToolsKey(input, modifier)) guest.toggleDevTools()
      else if (popupOf !== null && input.key === 'Escape') askPopup({ kind: 'close' })
      else return
      event.preventDefault()
    })
    const askPopup = (request: PopupRequest) =>
      send(IpcChannel.extensionPopupRequested, guest.id, request)
    if (popupOf !== null) {
      guest.on('preferred-size-changed', (_event, { width, height }) =>
        askPopup({ kind: 'resize', width, height }),
      )
      return
    }
    watchBrowserPage(guest)
    extensions.addTab(guest, address)
    guest.on('context-menu', (_event, target) =>
      Menu.buildFromTemplate(pageMenu(guest, target, extensions.menuItems(guest, target))).popup({
        window,
      }),
    )
  })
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
