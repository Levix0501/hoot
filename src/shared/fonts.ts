/**
 * The interface font size in CSS pixels: what Hoot uses until another is picked,
 * and how small and how large it can be set. 14px matches the interface's body
 * text (`text-sm` and chat prose at the browser's 16px root).
 */
export const UI_FONT_SIZE = { default: 14, min: 12, max: 20 } as const

/**
 * The terminal and code font size in CSS pixels: what Hoot uses until another
 * is picked, and how small and how large it can be set.
 */
export const CODE_FONT_SIZE = { default: 14, min: 10, max: 24 } as const

/**
 * The typography picked on the settings' Appearance page: the font family and
 * size for the interface, and those for terminals and code. A `null` family
 * means Hoot's own default: the system font for the interface, and Geist Mono
 * for terminals and code.
 */
export interface FontSettings {
  uiFont: string | null
  uiFontSize: number
  codeFont: string | null
  codeFontSize: number
}

/** A partial update to the font settings. */
export type FontSettingsChange = Partial<FontSettings>

/** The font settings until any of them is changed. */
export const DEFAULT_FONT_SETTINGS: FontSettings = {
  uiFont: null,
  uiFontSize: UI_FONT_SIZE.default,
  codeFont: null,
  codeFontSize: CODE_FONT_SIZE.default,
}

/** Maximum length accepted for a saved font family name. */
const MAX_FONT_NAME_LENGTH = 200

/** Control characters that cannot appear in a font family name. */
// oxlint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

/**
 * Cleans a font family name, returning `null` for none, empty text, or values
 * that are not valid font names.
 */
export function normalizeFontName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > MAX_FONT_NAME_LENGTH || CONTROL_CHARS.test(trimmed)) {
    return null
  }
  return trimmed
}

function sizeWithin(
  value: unknown,
  bounds: { readonly default: number; readonly min: number; readonly max: number },
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return bounds.default
  return Math.round(Math.max(bounds.min, Math.min(value, bounds.max)))
}

/** `size` brought within the interface font size limits, in whole pixels. */
export function uiFontSizeWithin(size: unknown): number {
  return sizeWithin(size, UI_FONT_SIZE)
}

/** `size` brought within the code and terminal font size limits, in whole pixels. */
export function codeFontSizeWithin(size: unknown): number {
  return sizeWithin(size, CODE_FONT_SIZE)
}

/** Reads stored font settings safely, falling back field by field to defaults. */
export function normalizeFontSettings(value: unknown): FontSettings {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_FONT_SETTINGS }
  const record = value as Record<string, unknown>
  return {
    uiFont: normalizeFontName(record.uiFont),
    uiFontSize: uiFontSizeWithin(record.uiFontSize),
    codeFont: normalizeFontName(record.codeFont),
    codeFontSize: codeFontSizeWithin(record.codeFontSize),
  }
}

/** Applies a partial change to `current`, keeping every field valid. */
export function withFontSettingsChange(
  current: FontSettings,
  change: FontSettingsChange,
): FontSettings {
  return {
    uiFont: change.uiFont !== undefined ? normalizeFontName(change.uiFont) : current.uiFont,
    uiFontSize:
      change.uiFontSize !== undefined ? uiFontSizeWithin(change.uiFontSize) : current.uiFontSize,
    codeFont: change.codeFont !== undefined ? normalizeFontName(change.codeFont) : current.codeFont,
    codeFontSize:
      change.codeFontSize !== undefined
        ? codeFontSizeWithin(change.codeFontSize)
        : current.codeFontSize,
  }
}

export function sameFontSettings(a: FontSettings, b: FontSettings): boolean {
  return (
    a.uiFont === b.uiFont &&
    a.uiFontSize === b.uiFontSize &&
    a.codeFont === b.codeFont &&
    a.codeFontSize === b.codeFontSize
  )
}

export function isDefaultFontSettings(settings: FontSettings): boolean {
  return sameFontSettings(settings, DEFAULT_FONT_SETTINGS)
}

/** Quotes a font family name for use in CSS `font-family` or Canvas `font`. */
export function quoteFontFamily(family: string): string {
  return JSON.stringify(family)
}

/**
 * The root `html` font size in CSS pixels for `uiFontSize`: 16px at the
 * default 14px so that `text-sm` (`0.875rem`) renders at `uiFontSize`.
 */
export function rootFontSizePx(uiFontSize: number): number {
  return (16 * uiFontSizeWithin(uiFontSize)) / UI_FONT_SIZE.default
}

/**
 * The font size and line height in CSS pixels for the code file editor:
 * 13px / 20px at the default 14px code font size.
 */
export function editorFontMetrics(codeFontSize: number): { fontSize: number; lineHeight: number } {
  const fontSize = Math.max(CODE_FONT_SIZE.min, codeFontSizeWithin(codeFontSize) - 1)
  return { fontSize, lineHeight: Math.round(((fontSize * 20) / 13) * 10) / 10 }
}

/**
 * The font size and line height in CSS pixels for worktree change diffs:
 * 12px / 21.6px at the default 14px code font size.
 */
export function diffFontMetrics(codeFontSize: number): { fontSize: number; lineHeight: number } {
  const fontSize = Math.max(CODE_FONT_SIZE.min, codeFontSizeWithin(codeFontSize) - 2)
  return { fontSize, lineHeight: Math.round(fontSize * 1.8 * 10) / 10 }
}

/**
 * The font size and line height in CSS pixels for code blocks and diffs in
 * chats: 12px / 18px at the default 14px code font size.
 */
export function chatCodeFontMetrics(codeFontSize: number): {
  fontSize: number
  lineHeight: number
} {
  const fontSize = Math.max(CODE_FONT_SIZE.min, codeFontSizeWithin(codeFontSize) - 2)
  return { fontSize, lineHeight: Math.round(fontSize * 1.5 * 10) / 10 }
}

/** The height in CSS pixels of a file header in worktree diffs: 37px at default 14px UI size. */
export function workChangesHeaderHeight(uiFontSize: number): number {
  return Math.round((37 * uiFontSizeWithin(uiFontSize)) / UI_FONT_SIZE.default)
}
