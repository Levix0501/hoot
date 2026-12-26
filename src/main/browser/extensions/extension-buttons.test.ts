import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeTestFolder } from '../../test-support'
import type { TellEvent } from './extension-api'
import { ExtensionData } from './extension-data'
import type { ExtensionButtons as Buttons } from './extension-buttons'
import { ExtensionTabs } from './extension-tabs'
import { callMethod, FakePage, READER, runningExtension } from './test-support'

vi.mock('electron', () => ({
  nativeImage: {
    // Gives a picture back by its pixels.
    createFromBitmap: (bitmap: Buffer) => ({ toDataURL: () => `bitmap:${[...bitmap]}` }),
  },
}))

const { cssColor, ExtensionButtons, ownFile } = await import('./extension-buttons')

describe('cssColor', () => {
  it('has a color as CSS has it', () => {
    expect(cssColor('#f00')).toBe('#f00')
    expect(cssColor([255, 0, 10, 255])).toBe('rgb(255 0 10 / 100%)')
    expect(cssColor([255, 0, 10])).toBe('rgb(255 0 10 / 100%)')
    expect(cssColor([0, 0, 0, 0])).toBe('rgb(0 0 0 / 0%)')
  })
})

describe('ownFile', () => {
  it("is a file of the extension's, named from where it calls", () => {
    const extension = runningExtension()
    const at = (page: string) => ({ extension, url: `${extension.url}${page}` })
    expect(ownFile(at('worker.js'), 'icons/on.png')).toBe('/icons/on.png')
    expect(ownFile(at('ui/popup.html'), '../icons/on.png')).toBe('/icons/on.png')
    expect(ownFile(at('ui/popup.html'), '/icons/on%20top.png')).toBe('/icons/on top.png')
    expect(ownFile(at('worker.js'), `${extension.url}icons/on.png`)).toBe('/icons/on.png')
  })

  it('is none for a file elsewhere', () => {
    const extension = runningExtension()
    const caller = { extension, url: `${extension.url}worker.js` }
    expect(ownFile(caller, 'https://example.com/on.png')).toBeNull()
    expect(ownFile(caller, 'file:///etc/hosts')).toBeNull()
    expect(ownFile(caller, undefined)).toBeNull()
  })
})

describe('ExtensionButtons', () => {
  let folder: string
  let page: FakePage
  let buttons: Buttons
  const tell = vi.fn<TellEvent>()
  const changed = vi.fn<() => void>()
  const extension = runningExtension({
    action: { default_title: 'Read', default_popup: 'popup.html' },
  })
  const popup = `chrome-extension://${READER}/popup.html`

  /** The buttons as they are once Hoot started anew, with the extension on. */
  async function start(): Promise<void> {
    const nothing = vi.fn<() => void>()
    const host = { window: () => null, open: nothing, show: nothing, close: nothing }
    const tabs = new ExtensionTabs(host, tell)
    buttons = new ExtensionButtons(tabs, new ExtensionData(folder), tell, changed)
    page = new FakePage(1, 'https://a.com/')
    tabs.add(page.contents, page.url)
    await buttons.add(extension)
  }

  const call = (name: string, ...args: unknown[]) =>
    callMethod(buttons.methods, extension, `action.${name}`, ...args)

  /** The presses the extension was told of. */
  const clicks = () => tell.mock.calls.filter(([name]) => name === 'action.onClicked')

  beforeEach(async () => {
    vi.clearAllMocks()
    folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-buttons-')))
    await start()
  })

  afterEach(async () => {
    await removeTestFolder(folder)
  })

  it('has a button as the manifest says, and none without an action', async () => {
    await buttons.add(runningExtension({}, 'ponmlkjihgfedcbaponmlkjihgfedcba'))
    expect(buttons.list()).toEqual([
      {
        id: READER,
        name: 'Reader',
        icon: null,
        title: 'Read',
        badge: '',
        badgeColor: null,
        badgeTextColor: null,
        enabled: true,
        tabs: {},
      },
    ])
  })

  it('looks different on one tab until that goes to another page', async () => {
    await call('setBadgeText', { text: '2', tabId: 1 })
    await call('setTitle', { title: 'Two found', tabId: 1 })
    expect(buttons.list()[0]).toMatchObject({
      badge: '',
      title: 'Read',
      tabs: { 1: { badge: '2', title: 'Two found' } },
    })
    expect(await call('getBadgeText', { tabId: 1 })).toBe('2')
    expect(await call('getBadgeText', {})).toBe('')
    page.emit('did-navigate')
    expect(buttons.list()[0]!.tabs).toEqual({})
  })

  it('takes a picture by its pixels, red first, and shows it blue first, as Chromium does', async () => {
    const imageData = { width: 1, height: 1, data: new Uint8Array([1, 2, 3, 4]) }
    await call('setIcon', { imageData })
    expect(buttons.list()[0]!.icon).toBe('bitmap:3,2,1,4')
    await call('setIcon', { imageData: { 16: imageData } })
    await expect(call('setIcon', { imageData: { ...imageData, width: 2 } })).rejects.toThrow(
      'Argument 1 is not valid',
    )
  })

  it('opens its popup, the one of the tab first', async () => {
    expect(buttons.press(READER, page.contents)).toBe(popup)
    await call('setPopup', { popup: 'other.html', tabId: 1 })
    expect(buttons.press(READER, page.contents)).toBe(`chrome-extension://${READER}/other.html`)
    expect(await call('getPopup', {})).toBe(popup)
    expect(clicks()).toEqual([])
  })

  it('tells the extension of a press without a popup, unless it is off', async () => {
    await call('setPopup', { popup: '' })
    expect(buttons.press(READER, page.contents)).toBeNull()
    expect(clicks().map(([, args]) => args(extension))).toMatchObject([[{ id: 1 }]])
    await call('disable')
    expect(buttons.press(READER, page.contents)).toBeNull()
    expect(clicks()).toHaveLength(1)
  })

  it('keeps its popup and whether it is off over a restart, as Chrome does, and no more', async () => {
    await call('setPopup', { popup: '' })
    await call('disable')
    await call('setTitle', { title: 'Other' })
    await start()
    expect(await call('getPopup', {})).toBe('')
    expect(await call('isEnabled')).toBe(false)
    expect(await call('getTitle', {})).toBe('Read')
  })
})
