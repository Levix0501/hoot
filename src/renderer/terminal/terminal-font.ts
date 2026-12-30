import { CODE_FONT_SIZE, quoteFontFamily } from '../../shared/fonts'

/** The family name of Geist Mono, which comes with Hoot (from @fontsource-variable/geist-mono). */
export const GEIST_MONO = 'Geist Mono Variable'

/** What the Appearance page calls Hoot's default code font. */
export const DEFAULT_CODE_FONT_LABEL = 'Geist Mono'

/** The default interface font stack: San Francisco on macOS, Segoe UI on Windows. */
export const DEFAULT_UI_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"

export const TERMINAL_FONT_SIZE = CODE_FONT_SIZE.default

/**
 * Geist Mono first. Characters it lacks come from Menlo and the other fonts
 * Hoot's terminal used before, from a Nerd Font symbol font when one is
 * installed (for the icons many prompts use), and otherwise from the system's
 * fallback fonts (Chinese, emoji and so on).
 */
export const TERMINAL_FONT_FAMILY = [
  `"${GEIST_MONO}"`,
  'Menlo',
  'Monaco',
  '"Courier New"',
  '"Symbols Nerd Font Mono"',
  '"JetBrainsMono Nerd Font Mono"',
  '"MesloLGS NF"',
  'monospace',
].join(', ')

/** The CSS `font-family` stack for the interface, with the picked font ahead of the system stack. */
export function uiFontFamily(family: string | null): string {
  return family === null
    ? DEFAULT_UI_FONT_FAMILY
    : `${quoteFontFamily(family)}, ${DEFAULT_UI_FONT_FAMILY}`
}

/**
 * The CSS `font-family` stack for content: the interface's, with the picked
 * font ahead of it for the characters it has.
 */
export function contentFontFamily(family: string | null): string {
  return family === null
    ? 'var(--ui-font-family)'
    : `${quoteFontFamily(family)}, var(--ui-font-family)`
}

/** The CSS `font-family` stack for terminals and code, with the picked font ahead of Geist Mono and fallbacks. */
export function codeFontFamily(family: string | null): string {
  return family === null
    ? TERMINAL_FONT_FAMILY
    : `${quoteFontFamily(family)}, ${TERMINAL_FONT_FAMILY}`
}

/**
 * Loads every face of Geist Mono, and the picked code font if one is set.
 * Terminals measure their cells with their font when they open, and the WebGL
 * renderer draws each character with the faces loaded when it first appears.
 */
export async function loadTerminalFont(customFamily: string | null = null): Promise<void> {
  const faces = Array.from(document.fonts).filter(
    (face) => face.family.replaceAll('"', '') === GEIST_MONO,
  )
  const loads: Array<Promise<unknown>> = faces.map((face) => face.load())
  if (customFamily !== null) {
    loads.push(document.fonts.load(`${TERMINAL_FONT_SIZE}px ${quoteFontFamily(customFamily)}`))
  }
  await Promise.allSettled(loads)
}
