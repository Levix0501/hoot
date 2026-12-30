import { describe, expect, it } from 'vitest'
import {
  chatCodeLineHeight,
  CODE_FONT_SIZE,
  codeFontSizeWithin,
  CONTENT_FONT_SIZE,
  contentFontSizeWithin,
  DEFAULT_FONT_SETTINGS,
  diffLineHeight,
  editorLineHeight,
  normalizeFontName,
  normalizeFontSettings,
  quoteFontFamily,
  rootFontSizePx,
  sameFontSettings,
  TERMINAL_FONT_SIZE,
  terminalFontOf,
  terminalFontSizeWithin,
  UI_FONT_SIZE,
  uiFontSizeWithin,
  withFontSettingsChange,
  workChangesHeaderHeight,
} from './fonts'

describe('fonts', () => {
  it('normalizes font names and rejects blank or control-character values', () => {
    expect(normalizeFontName(null)).toBeNull()
    expect(normalizeFontName(undefined)).toBeNull()
    expect(normalizeFontName(42)).toBeNull()
    expect(normalizeFontName('')).toBeNull()
    expect(normalizeFontName('   ')).toBeNull()
    expect(normalizeFontName('Inter\nbody {}')).toBeNull()
    expect(normalizeFontName('a'.repeat(201))).toBeNull()
    expect(normalizeFontName('  JetBrains Mono  ')).toBe('JetBrains Mono')
  })

  it('clamps font sizes to whole pixels within bounds', () => {
    expect(uiFontSizeWithin(undefined)).toBe(UI_FONT_SIZE.default)
    expect(uiFontSizeWithin(Number.NaN)).toBe(UI_FONT_SIZE.default)
    expect(uiFontSizeWithin(4)).toBe(UI_FONT_SIZE.min)
    expect(uiFontSizeWithin(40)).toBe(UI_FONT_SIZE.max)
    expect(uiFontSizeWithin(15.6)).toBe(16)

    expect(contentFontSizeWithin('16')).toBe(CONTENT_FONT_SIZE.default)
    expect(contentFontSizeWithin(4)).toBe(CONTENT_FONT_SIZE.min)
    expect(contentFontSizeWithin(40)).toBe(CONTENT_FONT_SIZE.max)
    expect(contentFontSizeWithin(17.5)).toBe(18)

    expect(codeFontSizeWithin(undefined)).toBe(CODE_FONT_SIZE.default)
    expect(codeFontSizeWithin(Number.POSITIVE_INFINITY)).toBe(CODE_FONT_SIZE.default)
    expect(codeFontSizeWithin(2)).toBe(CODE_FONT_SIZE.min)
    expect(codeFontSizeWithin(99)).toBe(CODE_FONT_SIZE.max)
    expect(codeFontSizeWithin(13.4)).toBe(13)

    expect(terminalFontSizeWithin(null)).toBe(TERMINAL_FONT_SIZE.default)
    expect(terminalFontSizeWithin(2)).toBe(TERMINAL_FONT_SIZE.min)
    expect(terminalFontSizeWithin(99)).toBe(TERMINAL_FONT_SIZE.max)
    expect(terminalFontSizeWithin(15.5)).toBe(16)
  })

  it('normalizes stored settings field by field', () => {
    expect(normalizeFontSettings(null)).toEqual(DEFAULT_FONT_SETTINGS)
    expect(normalizeFontSettings('bad')).toEqual(DEFAULT_FONT_SETTINGS)
    expect(
      normalizeFontSettings({
        uiFont: '  PingFang SC ',
        uiFontSize: 15,
        contentFont: ' Georgia ',
        contentFontSize: 2,
        codeFont: '   ',
        codeFontSize: 100,
        terminalFont: ' Menlo',
        terminalFontSize: 'big',
      }),
    ).toEqual({
      uiFont: 'PingFang SC',
      uiFontSize: 15,
      contentFont: 'Georgia',
      contentFontSize: CONTENT_FONT_SIZE.min,
      codeFont: null,
      codeFontSize: CODE_FONT_SIZE.max,
      terminalFont: 'Menlo',
      terminalFontSize: TERMINAL_FONT_SIZE.default,
    })
  })

  it('reads settings from before content had a size of its own', () => {
    const before = { uiFont: 'Inter', uiFontSize: 15, codeFont: null, codeFontSize: 16 }
    expect(normalizeFontSettings(before)).toEqual({
      ...before,
      contentFont: null,
      contentFontSize: 15,
      terminalFont: null,
      terminalFontSize: 16,
    })
    // The interface could be larger then than it can be now.
    expect(normalizeFontSettings({ ...before, uiFontSize: 20 })).toMatchObject({
      uiFontSize: UI_FONT_SIZE.max,
      contentFontSize: 20,
    })
    // An interface made smaller leaves content at its default.
    expect(normalizeFontSettings({ ...before, uiFontSize: 12 })).toMatchObject({
      uiFontSize: 12,
      contentFontSize: CONTENT_FONT_SIZE.default,
    })
    // The size that was the default of both is none that was picked, until all three are saved.
    const former = { ...before, uiFontSize: 14, codeFontSize: 14 }
    expect(normalizeFontSettings(former)).toEqual({ ...DEFAULT_FONT_SETTINGS, uiFont: 'Inter' })
    expect(normalizeFontSettings({ ...former, contentFontSize: 15 })).toEqual({
      ...former,
      contentFont: null,
      contentFontSize: 15,
      terminalFont: null,
      terminalFontSize: 14,
    })
  })

  it('reads settings from before terminals had a size of their own', () => {
    const { terminalFont: _font, terminalFontSize: _size, ...before } = DEFAULT_FONT_SETTINGS
    // Their own default, unless a size was picked for code, which they were as large as.
    expect(normalizeFontSettings(before)).toEqual(DEFAULT_FONT_SETTINGS)
    expect(normalizeFontSettings({ ...before, codeFont: 'Menlo', codeFontSize: 16 })).toEqual({
      ...before,
      codeFont: 'Menlo',
      codeFontSize: 16,
      terminalFont: null,
      terminalFontSize: 16,
    })
    // What is the default now was picked where the default was another one.
    const { contentFont: _contentFont, contentFontSize: _contentSize, ...former } = before
    expect(normalizeFontSettings(former)).toMatchObject({ codeFontSize: 12, terminalFontSize: 12 })
    // From then on, the two are set apart.
    const after = { ...DEFAULT_FONT_SETTINGS, codeFontSize: 16, terminalFontSize: 12 }
    expect(normalizeFontSettings(after)).toEqual(after)
  })

  it('applies partial changes without losing untouched fields', () => {
    const first = withFontSettingsChange(DEFAULT_FONT_SETTINGS, { uiFont: 'Inter', uiFontSize: 16 })
    expect(first).toEqual({
      uiFont: 'Inter',
      uiFontSize: 16,
      contentFont: null,
      contentFontSize: 14,
      codeFont: null,
      codeFontSize: 12,
      terminalFont: null,
      terminalFontSize: 14,
    })
    const second = withFontSettingsChange(first, { codeFont: 'Menlo', uiFont: null })
    expect(second).toEqual({
      uiFont: null,
      uiFontSize: 16,
      contentFont: null,
      contentFontSize: 14,
      codeFont: 'Menlo',
      codeFontSize: 12,
      terminalFont: null,
      terminalFontSize: 14,
    })
    expect(sameFontSettings(first, second)).toBe(false)
    const third = withFontSettingsChange(second, { contentFont: 'Georgia', contentFontSize: 18 })
    expect(third).toEqual({ ...second, contentFont: 'Georgia', contentFontSize: 18 })
    expect(sameFontSettings(second, third)).toBe(false)
    const fourth = withFontSettingsChange(third, { terminalFont: 'Monaco', terminalFontSize: 13 })
    expect(fourth).toEqual({ ...third, terminalFont: 'Monaco', terminalFontSize: 13 })
    expect(sameFontSettings(third, fourth)).toBe(false)
    expect(sameFontSettings(fourth, { ...fourth })).toBe(true)
  })

  it('draws terminals in the font of code until they have one of their own', () => {
    expect(terminalFontOf(DEFAULT_FONT_SETTINGS)).toBeNull()
    const code = { ...DEFAULT_FONT_SETTINGS, codeFont: 'Menlo' }
    expect(terminalFontOf(code)).toBe('Menlo')
    expect(terminalFontOf({ ...code, terminalFont: 'Monaco' })).toBe('Monaco')
  })

  it('quotes font family names safely for CSS', () => {
    expect(quoteFontFamily('PingFang SC')).toBe('"PingFang SC"')
    expect(quoteFontFamily('Font "Quoted"')).toBe('"Font \\"Quoted\\""')
  })

  it('sizes the interface and lines of code by them', () => {
    expect(rootFontSizePx(UI_FONT_SIZE.default)).toBeCloseTo(14.857, 3)
    expect(rootFontSizePx(14)).toBe(16)
    expect(workChangesHeaderHeight(UI_FONT_SIZE.default)).toBe(34)
    expect(workChangesHeaderHeight(16)).toBe(42)

    expect(editorLineHeight(CODE_FONT_SIZE.default)).toBe(18.5)
    expect(diffLineHeight(CODE_FONT_SIZE.default)).toBe(21.6)
    expect(chatCodeLineHeight(CODE_FONT_SIZE.default)).toBe(20)
    expect(editorLineHeight(16)).toBe(24.6)
    expect(diffLineHeight(16)).toBe(28.8)
    expect(chatCodeLineHeight(16)).toBe(26.7)
  })
})
