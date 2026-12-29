import { describe, expect, it } from 'vitest'
import {
  chatCodeFontMetrics,
  CODE_FONT_SIZE,
  codeFontSizeWithin,
  DEFAULT_FONT_SETTINGS,
  diffFontMetrics,
  editorFontMetrics,
  isDefaultFontSettings,
  normalizeFontName,
  normalizeFontSettings,
  quoteFontFamily,
  rootFontSizePx,
  sameFontSettings,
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

  it('clamps interface and code font sizes to whole pixels within bounds', () => {
    expect(uiFontSizeWithin(undefined)).toBe(UI_FONT_SIZE.default)
    expect(uiFontSizeWithin(Number.NaN)).toBe(UI_FONT_SIZE.default)
    expect(uiFontSizeWithin(4)).toBe(UI_FONT_SIZE.min)
    expect(uiFontSizeWithin(40)).toBe(UI_FONT_SIZE.max)
    expect(uiFontSizeWithin(15.6)).toBe(16)

    expect(codeFontSizeWithin(undefined)).toBe(CODE_FONT_SIZE.default)
    expect(codeFontSizeWithin(Number.POSITIVE_INFINITY)).toBe(CODE_FONT_SIZE.default)
    expect(codeFontSizeWithin(2)).toBe(CODE_FONT_SIZE.min)
    expect(codeFontSizeWithin(99)).toBe(CODE_FONT_SIZE.max)
    expect(codeFontSizeWithin(13.4)).toBe(13)
  })

  it('normalizes stored settings field by field', () => {
    expect(normalizeFontSettings(null)).toEqual(DEFAULT_FONT_SETTINGS)
    expect(normalizeFontSettings('bad')).toEqual(DEFAULT_FONT_SETTINGS)
    expect(
      normalizeFontSettings({
        uiFont: '  PingFang SC ',
        uiFontSize: 18,
        codeFont: '   ',
        codeFontSize: 100,
      }),
    ).toEqual({
      uiFont: 'PingFang SC',
      uiFontSize: 18,
      codeFont: null,
      codeFontSize: CODE_FONT_SIZE.max,
    })
  })

  it('applies partial changes without losing untouched fields', () => {
    const first = withFontSettingsChange(DEFAULT_FONT_SETTINGS, { uiFont: 'Inter', uiFontSize: 16 })
    expect(first).toEqual({
      uiFont: 'Inter',
      uiFontSize: 16,
      codeFont: null,
      codeFontSize: 14,
    })
    const second = withFontSettingsChange(first, { codeFont: 'Menlo', uiFont: null })
    expect(second).toEqual({
      uiFont: null,
      uiFontSize: 16,
      codeFont: 'Menlo',
      codeFontSize: 14,
    })
    expect(isDefaultFontSettings(DEFAULT_FONT_SETTINGS)).toBe(true)
    expect(isDefaultFontSettings(second)).toBe(false)
    expect(sameFontSettings(first, second)).toBe(false)
  })

  it('quotes font family names safely for CSS', () => {
    expect(quoteFontFamily('PingFang SC')).toBe('"PingFang SC"')
    expect(quoteFontFamily('Font "Quoted"')).toBe('"Font \\"Quoted\\""')
  })

  it('preserves exact default pixel metrics at default font sizes', () => {
    expect(rootFontSizePx(14)).toBe(16)
    expect(editorFontMetrics(14)).toEqual({ fontSize: 13, lineHeight: 20 })
    expect(diffFontMetrics(14)).toEqual({ fontSize: 12, lineHeight: 21.6 })
    expect(chatCodeFontMetrics(14)).toEqual({ fontSize: 12, lineHeight: 18 })
    expect(workChangesHeaderHeight(14)).toBe(37)
  })

  it('scales derived metrics cleanly when font sizes change', () => {
    expect(rootFontSizePx(16)).toBeCloseTo(18.2857, 3)
    expect(editorFontMetrics(16)).toEqual({ fontSize: 15, lineHeight: 23.1 })
    expect(diffFontMetrics(16)).toEqual({ fontSize: 14, lineHeight: 25.2 })
    expect(chatCodeFontMetrics(16)).toEqual({ fontSize: 14, lineHeight: 21 })
    expect(workChangesHeaderHeight(16)).toBe(42)

    expect(editorFontMetrics(10)).toEqual({ fontSize: 10, lineHeight: 15.4 })
    expect(diffFontMetrics(10)).toEqual({ fontSize: 10, lineHeight: 18 })
    expect(chatCodeFontMetrics(10)).toEqual({ fontSize: 10, lineHeight: 15 })
  })
})
