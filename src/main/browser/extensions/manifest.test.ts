import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../../test-support'
import {
  bestSize,
  extensionFile,
  extensionPage,
  iconIn,
  manifestIn,
  readManifest,
} from './manifest'

const ID = 'abcdefghijklmnopabcdefghijklmnop'

describe('readManifest', () => {
  it('reads what Hoot uses', () => {
    expect(
      readManifest({
        manifest_version: 3,
        name: 'Reader',
        version: '1.2',
        icons: { 16: 'small.png', 48: 'middle.png', 128: 'large.png' },
        action: { default_title: 'Read', default_popup: 'popup.html' },
        background: { service_worker: 'worker.js' },
        permissions: ['tabs', 'storage'],
        host_permissions: ['<all_urls>'],
        options_ui: { page: 'options.html' },
        commands: { read: { suggested_key: { default: 'Alt+R' }, description: 'Reads' }, stop: {} },
      }),
    ).toEqual({
      name: 'Reader',
      version: '1.2',
      permissions: ['tabs', 'storage'],
      hosts: ['<all_urls>'],
      worker: true,
      action: { title: 'Read', popup: 'popup.html' },
      icon: 'middle.png',
      options: 'options.html',
      commands: [
        { name: 'read', description: 'Reads' },
        { name: 'stop', description: '' },
      ],
    })
  })

  it('has an extension with only a name and a version', () => {
    expect(readManifest({ manifest_version: 3, name: 'Bare', version: '1' })).toEqual({
      name: 'Bare',
      version: '1',
      permissions: [],
      hosts: [],
      worker: false,
      action: null,
      icon: null,
      options: null,
      commands: [],
    })
  })

  it('leaves out what is not as Chrome wants it', () => {
    const manifest = readManifest({
      manifest_version: 3,
      name: 'Odd',
      version: '1',
      permissions: ['tabs', { fileSystem: ['write'] }],
      action: 'popup.html',
      options_page: 7,
    })
    expect(manifest).toMatchObject({ permissions: ['tabs'], action: null, options: null })
  })

  it('is none for an older extension, an app, a theme or anything else', () => {
    const named = { name: 'Old', version: '1' }
    expect(readManifest({ manifest_version: 2, ...named })).toBeNull()
    expect(readManifest({ manifest_version: 3, ...named, app: { launch: {} } })).toBeNull()
    expect(readManifest({ manifest_version: 3, ...named, theme: {} })).toBeNull()
    expect(readManifest(null)).toBeNull()
  })
})

describe('bestSize', () => {
  it('is the smallest that is not drawn larger than it is, or else the largest', () => {
    expect(bestSize({ 16: 'a', 48: 'b', 128: 'c' })).toBe('b')
    expect(bestSize({ 16: 'a', 32: 'b' })).toBe('b')
    expect(bestSize({})).toBeUndefined()
  })
})

describe('extensionPage', () => {
  it('is in the extension, however it is named', () => {
    const page = `chrome-extension://${ID}/ui/page.html?tab=1`
    expect(extensionPage(ID, 'ui/page.html?tab=1')).toBe(page)
    expect(extensionPage(ID, '/ui/page.html?tab=1')).toBe(page)
    expect(extensionPage(ID, page)).toBe(page)
    expect(extensionPage(ID, 'https://example.com/')).toMatch(`chrome-extension://${ID}/https:`)
    expect(extensionPage(ID, '')).toBeNull()
    expect(extensionPage(ID, null)).toBeNull()
  })
})

describe('extensionFile', () => {
  it('does not lead out of its folder', () => {
    const folder = path.resolve('/extensions/one')
    expect(extensionFile(folder, 'icons/a.png')).toBe(path.join(folder, 'icons', 'a.png'))
    expect(extensionFile(folder, '../../other/a.png')).toBe(path.join(folder, 'other', 'a.png'))
  })
})

describe('in a folder', () => {
  let folder: string

  beforeEach(() => {
    folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-manifest-')))
  })

  afterEach(async () => {
    await removeTestFolder(folder)
  })

  function write(file: string, content: string | object | Uint8Array): void {
    const target = path.join(folder, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const isData = typeof content === 'string' || content instanceof Uint8Array
    fs.writeFileSync(target, isData ? content : JSON.stringify(content))
  }

  describe('manifestIn', () => {
    const manifest = {
      manifest_version: 3,
      name: '__MSG_extName__',
      version: '1',
      default_locale: 'en',
    }

    it("has the extension's name in Hoot's language, or else in its own", async () => {
      write('manifest.json', manifest)
      write('_locales/en/messages.json', { extName: { message: 'Reader' } })
      write('_locales/zh_CN/messages.json', { extname: { message: '阅读器' } })
      write('_locales/pt/messages.json', { extName: { message: 'Leitor' } })
      expect((await manifestIn(folder, 'zh-CN'))?.name).toBe('阅读器')
      expect((await manifestIn(folder, 'pt-BR'))?.name).toBe('Leitor')
      expect((await manifestIn(folder, 'ko'))?.name).toBe('Reader')
    })

    it('reads files that start with a byte order mark', async () => {
      write('manifest.json', `\uFEFF${JSON.stringify(manifest)}`)
      write('_locales/en/messages.json', `\uFEFF{"extName":{"message":"Reader"}}`)
      expect((await manifestIn(folder, 'en'))?.name).toBe('Reader')
    })

    it('is none without a manifest', async () => {
      expect(await manifestIn(folder, 'en')).toBeNull()
      write('manifest.json', '{')
      expect(await manifestIn(folder, 'en')).toBeNull()
    })
  })

  describe('iconIn', () => {
    it('is the image, of its type', async () => {
      write('a.png', new Uint8Array([1, 2]))
      write('a.SVG', '<svg/>')
      expect(await iconIn(folder, 'a.png')).toBe('data:image/png;base64,AQI=')
      expect(await iconIn(folder, 'a.SVG')).toBe('data:image/svg+xml;base64,PHN2Zy8+')
    })

    it('is none for a file that is missing or too large, or for none', async () => {
      write('large.png', new Uint8Array(512 * 1024 + 1))
      expect(await iconIn(folder, 'large.png')).toBeNull()
      expect(await iconIn(folder, 'missing.png')).toBeNull()
      expect(await iconIn(folder, null)).toBeNull()
    })
  })
})
