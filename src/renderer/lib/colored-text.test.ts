import { describe, expect, it } from 'vitest'
import { DARK_ANSI_COLORS, LIGHT_ANSI_COLORS } from '../terminal/themes'
import { coloredPieces, withoutColors } from './colored-text'

const PLAIN = {
  color: null,
  background: null,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
}
const ofTheme = (index: number) => ({
  light: LIGHT_ANSI_COLORS[index],
  dark: DARK_ANSI_COLORS[index],
})

describe('coloredPieces', () => {
  it('is the text itself where nothing colors it', () => {
    expect(coloredPieces('ok\n  done')).toEqual([{ text: 'ok\n  done', ...PLAIN }])
    expect(coloredPieces('')).toEqual([])
  })

  it('takes the colors of the terminals here', () => {
    expect(coloredPieces('\x1b[31mno\x1b[39m, \x1b[1;92myes\x1b[0m.')).toEqual([
      { text: 'no', ...PLAIN, color: ofTheme(1) },
      { text: ', ', ...PLAIN },
      { text: 'yes', ...PLAIN, color: ofTheme(10), bold: true },
      { text: '.', ...PLAIN },
    ])
  })

  it('knows the colors a program names by a number or by their parts', () => {
    const [cube, gray, exact] = coloredPieces(
      '\x1b[38;5;208ma\x1b[38;5;244mb\x1b[38;2;1;2;3mc',
    ).map(({ color }) => color?.dark)
    expect([cube, gray, exact]).toEqual(['rgb(255 135 0)', 'rgb(128 128 128)', 'rgb(1 2 3)'])
  })

  it('takes what a text is on, and what else is in the same sequence', () => {
    expect(coloredPieces('\x1b[48;5;3;4;33mwarn\x1b[24;49m x\x1b[0;41m FAIL ')).toEqual([
      { text: 'warn', ...PLAIN, color: ofTheme(3), background: ofTheme(3), underline: true },
      { text: ' x', ...PLAIN, color: ofTheme(3) },
      { text: ' FAIL ', ...PLAIN, background: ofTheme(1) },
    ])
  })

  it('shows nothing of a sequence that was cut in two', () => {
    expect(withoutColors('a\x1b[3\n…\n\x1b[32mb\x1b[0m')).toBe('a\n…\nb')
  })
})
