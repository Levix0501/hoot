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
      contentFont: null,
      contentFontSize: 14,
      codeFont: null,
      codeFontSize: 12,
      terminalFont: null,
      terminalFontSize: 14,
    })
    expect(new FontStore(directory).settings).toEqual(first.settings)

    first.update({ contentFont: 'Georgia', contentFontSize: 18 })
    first.update({ codeFont: 'Menlo', codeFontSize: 15 })
    first.update({ terminalFont: 'Monaco', terminalFontSize: 13 })
    expect(saved()).toEqual({
      fonts: {
        uiFont: 'Inter',
        uiFontSize: 16,
        contentFont: 'Georgia',
        contentFontSize: 18,
        codeFont: 'Menlo',
        codeFontSize: 15,
        terminalFont: 'Monaco',
        terminalFontSize: 13,
      },
    })
    expect(new FontStore(directory).settings).toEqual(first.settings)
  })

  it('reports each effective change once', () => {
    const store = new FontStore(directory)
    const changes: FontSettings[] = []
    store.on('changed', (settings) => changes.push(settings))
    store.update({ uiFontSize: 13 })
    store.update({ uiFontSize: 16 })
    store.update({ uiFontSize: 16 })
    store.update({ codeFont: 'Menlo' })
    expect(changes).toEqual([
      { ...DEFAULT_FONT_SETTINGS, uiFontSize: 16 },
      { ...DEFAULT_FONT_SETTINGS, uiFontSize: 16, codeFont: 'Menlo' },
    ])
  })

  it('shares settings.json with AppearanceStore without overwriting it', () => {
    const appearance = new AppearanceStore(directory)
    const fonts = new FontStore(directory)
    appearance.select('dark')
    fonts.update({ codeFont: 'Menlo', codeFontSize: 15 })
    expect(saved()).toEqual({
      appearance: 'dark',
      fonts: { ...DEFAULT_FONT_SETTINGS, codeFont: 'Menlo', codeFontSize: 15 },
    })
    expect(new AppearanceStore(directory).appearance).toBe('dark')
    expect(new FontStore(directory).settings.codeFont).toBe('Menlo')
  })

  it('sets content apart from the interface, whose size it had before', () => {
    writeSettings({
      fonts: { uiFont: null, uiFontSize: 16, codeFont: null, codeFontSize: 14 },
    })
    const store = new FontStore(directory)
    expect(store.settings).toEqual({
      ...DEFAULT_FONT_SETTINGS,
      uiFontSize: 16,
      contentFontSize: 16,
    })
    store.update({ uiFontSize: 12 })
    expect(new FontStore(directory).settings).toEqual({
      ...DEFAULT_FONT_SETTINGS,
      uiFontSize: 12,
      contentFontSize: 16,
    })
  })

  it('sets terminals apart from code, whose size they had before', () => {
    const { terminalFont: _font, terminalFontSize: _size, ...before } = DEFAULT_FONT_SETTINGS
    writeSettings({ fonts: before })
    expect(new FontStore(directory).settings).toEqual(DEFAULT_FONT_SETTINGS)

    writeSettings({ fonts: { ...before, codeFontSize: 16 } })
    const store = new FontStore(directory)
    expect(store.settings).toMatchObject({ codeFontSize: 16, terminalFontSize: 16 })
    store.update({ codeFontSize: 12 })
    expect(new FontStore(directory).settings).toMatchObject({
      codeFontSize: 12,
      terminalFontSize: 16,
    })
  })

  it('recovers cleanly when saved values are invalid or malformed', () => {
    writeSettings({
      fonts: {
        uiFont: 123,
        uiFontSize: 999,
        contentFont: 'a\nb',
        contentFontSize: 1,
        codeFont: '  ',
        codeFontSize: 'big',
        terminalFont: [],
        terminalFontSize: 100,
      },
    })
    expect(new FontStore(directory).settings).toEqual({
      uiFont: null,
      uiFontSize: 16,
      contentFont: null,
      contentFontSize: 12,
      codeFont: null,
      codeFontSize: 12,
      terminalFont: null,
      terminalFontSize: 24,
    })

    writeSettings('{ not json')
    const store = new FontStore(directory)
    expect(store.settings).toEqual(DEFAULT_FONT_SETTINGS)
    store.update({ uiFontSize: 15 })
    expect(saved()).toEqual({ fonts: { ...DEFAULT_FONT_SETTINGS, uiFontSize: 15 } })
  })
})
