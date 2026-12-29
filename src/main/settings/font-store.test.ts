import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_FONT_SETTINGS, type FontSettings } from '../../shared/fonts'
import { removeTestFolder } from '../test-support'
import { AppearanceStore } from './appearance-store'
import { FontStore } from './font-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-fonts-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('FontStore', () => {
  it('uses defaults when nothing was saved, without writing anything', () => {
    expect(new FontStore(directory).settings).toEqual(DEFAULT_FONT_SETTINGS)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves updates and preserves them across instances', () => {
    const first = new FontStore(directory)
    first.update({ uiFont: 'Inter', uiFontSize: 16 })
    expect(first.settings).toEqual({
      uiFont: 'Inter',
      uiFontSize: 16,
      codeFont: null,
      codeFontSize: 14,
    })
    expect(new FontStore(directory).settings).toEqual(first.settings)

    first.update({ codeFont: 'Menlo', codeFontSize: 15 })
    expect(saved()).toEqual({
      fonts: {
        uiFont: 'Inter',
        uiFontSize: 16,
        codeFont: 'Menlo',
        codeFontSize: 15,
      },
    })
    expect(new FontStore(directory).settings).toEqual(first.settings)
  })

  it('reports each effective change once', () => {
    const store = new FontStore(directory)
    const changes: FontSettings[] = []
    store.on('changed', (settings) => changes.push(settings))
    store.update({ uiFontSize: 14 })
    store.update({ uiFontSize: 16 })
    store.update({ uiFontSize: 16 })
    store.update({ codeFont: 'Menlo' })
    expect(changes).toEqual([
      { uiFont: null, uiFontSize: 16, codeFont: null, codeFontSize: 14 },
      { uiFont: null, uiFontSize: 16, codeFont: 'Menlo', codeFontSize: 14 },
    ])
  })

  it('shares settings.json with AppearanceStore without overwriting it', () => {
    const appearance = new AppearanceStore(directory)
    const fonts = new FontStore(directory)
    appearance.select('dark')
    fonts.update({ codeFont: 'Menlo', codeFontSize: 15 })
    expect(saved()).toEqual({
      appearance: 'dark',
      fonts: {
        uiFont: null,
        uiFontSize: 14,
        codeFont: 'Menlo',
        codeFontSize: 15,
      },
    })
    expect(new AppearanceStore(directory).appearance).toBe('dark')
    expect(new FontStore(directory).settings.codeFont).toBe('Menlo')
  })

  it('recovers cleanly when saved values are invalid or malformed', () => {
    writeSettings({ fonts: { uiFont: 123, uiFontSize: 999, codeFont: '  ', codeFontSize: 'big' } })
    expect(new FontStore(directory).settings).toEqual({
      uiFont: null,
      uiFontSize: 20,
      codeFont: null,
      codeFontSize: 14,
    })

    writeSettings('{ not json')
    const store = new FontStore(directory)
    expect(store.settings).toEqual(DEFAULT_FONT_SETTINGS)
    store.update({ uiFontSize: 15 })
    expect(saved()).toEqual({
      fonts: { uiFont: null, uiFontSize: 15, codeFont: null, codeFontSize: 14 },
    })
  })
})
