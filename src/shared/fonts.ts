/**
 * The interface font size in CSS pixels, that of its body text (`text-sm`):
 * what Hoot uses until another is picked, and how small and how large it can be
 * set.
 */
export const UI_FONT_SIZE = { default: 13, min: 11, max: 16 } as const

/**
 * The font size of content in CSS pixels: what Hoot uses until another is
 * picked, and how small and how large it can be set. Content is what is read
 * and written in Hoot as text, such as Markdown files, chats and tasks'
 * descriptions; 14px is the size of a chat's text.
 */
export const CONTENT_FONT_SIZE = { default: 14, min: 12, max: 24 } as const

/**
 * The font size of code, such as files, diffs and code blocks in chats, in CSS
 * pixels: what Hoot uses until another is picked, and how small and how large
 * it can be set.
 */
export const CODE_FONT_SIZE = { default: 12, min: 8, max: 24 } as const

/**
 * The font size of terminals in CSS pixels: what Hoot uses until another is
 * picked, and how small and how large it can be set.
 */
export const TERMINAL_FONT_SIZE = { default: 14, min: 8, max: 24 } as const

/**
 * The typography picked on the settings' Appearance page: the font family and
 * size for the interface, those for content, those for code, and those for
 * terminals. A `null` family means Hoot's own default: the system font for the
 * interface, the interface's font for content, Geist Mono for code, and the
 * font of code for terminals.
 */
export interface FontSettings {
  uiFont: string | null
  uiFontSize: number
  contentFont: string | null
  contentFontSize: number
  codeFont: string | null
  codeFontSize: number
  terminalFont: string | null
  terminalFontSize: number
}

/** A partial update to the font settings. */
export type FontSettingsChange = Partial<FontSettings>

/** The font settings until any of them is changed. */
export const DEFAULT_FONT_SETTINGS: FontSettings = {
  uiFont: null,
  uiFontSize: UI_FONT_SIZE.default,
  contentFont: null,
  contentFontSize: CONTENT_FONT_SIZE.default,
  codeFont: null,
  codeFontSize: CODE_FONT_SIZE.default,
  terminalFont: null,
  terminalFontSize: TERMINAL_FONT_SIZE.default,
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

/** `size` brought within the content font size limits, in whole pixels. */
export function contentFontSizeWithin(size: unknown): number {
  return sizeWithin(size, CONTENT_FONT_SIZE)
}

/** `size` brought within the code font size limits, in whole pixels. */
export function codeFontSizeWithin(size: unknown): number {
  return sizeWithin(size, CODE_FONT_SIZE)
}

/** `size` brought within the terminal font size limits, in whole pixels. */
export function terminalFontSizeWithin(size: unknown): number {
  return sizeWithin(size, TERMINAL_FONT_SIZE)
}

/** The default size of the interface and of code before content had a size of its own. */
const FORMER_DEFAULT_SIZE = 14

/**
 * Reads stored font settings safely, falling back field by field to defaults.
 *
 * Settings from before content had a size of its own hold the default of that
 * time for a size that was never picked: today's takes its place. Content,
 * which was as large as the interface, gets its own default, or stays as large
 * as it was where that is larger. Terminals, which were as large as code before
 * they had a size of their own, get their own default, or stay as large as they
 * were where that was picked.
 */
export function normalizeFontSettings(value: unknown): FontSettings {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_FONT_SETTINGS }
  const record = value as Record<string, unknown>
  const former = record.contentFontSize === undefined
  /** A saved size, or none where it is the default of the time it was saved. */
  const picked = (size: unknown, defaultSize: number) =>
    size === (former ? FORMER_DEFAULT_SIZE : defaultSize) ? undefined : size
  const codeFontSize = picked(record.codeFontSize, CODE_FONT_SIZE.default)
  return {
    uiFont: normalizeFontName(record.uiFont),
    uiFontSize: uiFontSizeWithin(picked(record.uiFontSize, UI_FONT_SIZE.default)),
    contentFont: normalizeFontName(record.contentFont),
    contentFontSize: former
      ? Math.max(CONTENT_FONT_SIZE.default, contentFontSizeWithin(record.uiFontSize))
      : contentFontSizeWithin(record.contentFontSize),
    codeFont: normalizeFontName(record.codeFont),
    codeFontSize: codeFontSizeWithin(codeFontSize),
    terminalFont: normalizeFontName(record.terminalFont),
    terminalFontSize: terminalFontSizeWithin(
      record.terminalFontSize === undefined ? codeFontSize : record.terminalFontSize,
    ),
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
    contentFont:
      change.contentFont !== undefined
        ? normalizeFontName(change.contentFont)
        : current.contentFont,
    contentFontSize:
      change.contentFontSize !== undefined
        ? contentFontSizeWithin(change.contentFontSize)
        : current.contentFontSize,
    codeFont: change.codeFont !== undefined ? normalizeFontName(change.codeFont) : current.codeFont,
    codeFontSize:
      change.codeFontSize !== undefined
        ? codeFontSizeWithin(change.codeFontSize)
        : current.codeFontSize,
    terminalFont:
      change.terminalFont !== undefined
        ? normalizeFontName(change.terminalFont)
        : current.terminalFont,
    terminalFontSize:
      change.terminalFontSize !== undefined
        ? terminalFontSizeWithin(change.terminalFontSize)
        : current.terminalFontSize,
  }
}

export function sameFontSettings(a: FontSettings, b: FontSettings): boolean {
  return (
    a.uiFont === b.uiFont &&
    a.uiFontSize === b.uiFontSize &&
    a.contentFont === b.contentFont &&
    a.contentFontSize === b.contentFontSize &&
    a.codeFont === b.codeFont &&
    a.codeFontSize === b.codeFontSize &&
    a.terminalFont === b.terminalFont &&
    a.terminalFontSize === b.terminalFontSize
  )
}

/** The font picked for terminals: their own, or else that of code; `null` for Hoot's default. */
export function terminalFontOf({ terminalFont, codeFont }: FontSettings): string | null {
  return terminalFont ?? codeFont
}

/** Quotes a font family name for use in CSS `font-family` or Canvas `font`. */
export function quoteFontFamily(family: string): string {
  return JSON.stringify(family)
}

/**
 * The interface font size in CSS pixels at which a `rem` is 16px, as it is in
 * the browser: `text-sm` (`0.875rem`) is as large as that then.
 */
const UI_FONT_SIZE_AT_16PX_REM = 14

/** The root `html` font size in CSS pixels at which `text-sm` renders at `uiFontSize`. */
export function rootFontSizePx(uiFontSize: number): number {
  return (16 * uiFontSizeWithin(uiFontSize)) / UI_FONT_SIZE_AT_16PX_REM
}

/** A line height in CSS pixels of `ratio` times the code font size, to a tenth of a pixel. */
function codeLineHeight(codeFontSize: number, ratio: number): number {
  return Math.round(codeFontSizeWithin(codeFontSize) * ratio * 10) / 10
}

/** The line height in CSS pixels of code in the file panel: 18.5px at the default 12px. */
export function editorLineHeight(codeFontSize: number): number {
  return codeLineHeight(codeFontSize, 20 / 13)
}

/** The line height in CSS pixels of worktree change diffs: 21.6px at the default 12px. */
export function diffLineHeight(codeFontSize: number): number {
  return codeLineHeight(codeFontSize, 1.8)
}

/** The line height in CSS pixels of code blocks and diffs in chats: 20px at the default 12px. */
export function chatCodeLineHeight(codeFontSize: number): number {
  return codeLineHeight(codeFontSize, 5 / 3)
}

/** The height in CSS pixels of a file header in worktree diffs: 34px at the default 13px. */
export function workChangesHeaderHeight(uiFontSize: number): number {
  return Math.round((37 * uiFontSizeWithin(uiFontSize)) / UI_FONT_SIZE_AT_16PX_REM)
}
