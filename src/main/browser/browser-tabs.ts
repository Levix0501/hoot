import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Menu, session, type BrowserWindow, type NativeImage } from 'electron'
import {
  BROWSER_PARTITION,
  browserKeyOf,
  isBrowserAddress,
  isDevToolsKey,
} from '../../shared/browser'
import { IpcChannel } from '../../shared/ipc'
import { primaryModifierFor } from '../../shared/shortcuts'
import { GIVEN_MEDIA_FOLDER } from '../issues/issue-media'
import { temporaryFolderOf } from '../session/temporary-folder'
import { pageMenu } from './page-menu'
import { watchBrowserPage } from './page-watches'

/** The permissions a browser tab's page is given: writing text a page's copy button copies. */
const GRANTED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write'])

let sessionSetUp = false

/**
 * Sets up the session the browser tabs' pages run in, once: it gives a page
 * no permission it asks for, such as the camera's or notifications', but
 * the one above, and tells sites it is the Chrome it is built on rather than
 * Electron and Hoot, which some sites would take for another browser. Nothing
 * may listen to its requests with `webRequest`: a listener keeps extensions
 * from blocking them.
 */
function setUpBrowserSession(): void {
  if (sessionSetUp) return
  sessionSetUp = true
  const browserSession = session.fromPartition(BROWSER_PARTITION)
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
 * window instead (see `browserKeyOf`), and a page has a menu of its own (see
 * `pageMenu`). What hoot's browser commands tell of each page is kept from
 * when it attaches (see `watchBrowserPage`).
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
  host.on('did-attach-webview', (_attached, guest) => {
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
      if (host.isDestroyed()) return
      if (key !== null) host.send(IpcChannel.browserKey, guest.id, key)
      else if (isDevToolsKey(input, modifier)) guest.toggleDevTools()
      else return
      event.preventDefault()
    })
    guest.on('context-menu', (_event, target) =>
      Menu.buildFromTemplate(pageMenu(guest, target)).popup({ window }),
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
