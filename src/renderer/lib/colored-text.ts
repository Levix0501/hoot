import { ANSI_COLOR_KEYS, DARK_ANSI_COLORS, LIGHT_ANSI_COLORS } from '../terminal/themes'

/** A color, under the light appearance and under the dark one. */
interface Color {
  light: string
  dark: string
}

/** A piece of what a program printed, all of it drawn the same. */
export interface ColoredPiece {
  text: string
  /** `null` for that of the text around it. */
  color: Color | null
  /** What it is on, where that is not the page. */
  background: Color | null
  bold: boolean
  dim: boolean
  italic: boolean
  underline: boolean
}

type Look = Omit<ColoredPiece, 'text'>

const PLAIN: Look = {
  color: null,
  background: null,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
}

/** A sequence that says how what comes after it is drawn. */
// oxlint-disable-next-line no-control-regex
const SEQUENCE = /\x1b\[([\d;]*)m/g

/** What is left of others, as of one cut in two, which shows nothing. */
// oxlint-disable-next-line no-control-regex
const REST = /\x1b(?:\[[\d;]*)?|[\0-\x08\x0b-\x1f\x7f]/g

/** How bright a part of a color in the terminal's cube is, by its place there, from 0 to 5. */
const step = (level: number) => (level === 0 ? 0 : 55 + level * 40)

/** A color of a terminal's by its number, as the terminals here have it: the 16 of their theme, those of a cube, and grays. */
function numbered(index: number): Color {
  if (index < ANSI_COLOR_KEYS.length) {
    return { light: LIGHT_ANSI_COLORS[index]!, dark: DARK_ANSI_COLORS[index]! }
  }
  const cube = index - 16
  const [red, green, blue] =
    index < 232
      ? [step(Math.floor(cube / 36)), step(Math.floor(cube / 6) % 6), step(cube % 6)]
      : Array.from({ length: 3 }, () => 8 + (index - 232) * 10)
  return exact(red!, green!, blue!)
}

function exact(red: number, green: number, blue: number): Color {
  const color = `rgb(${red} ${green} ${blue})`
  return { light: color, dark: color }
}

/** How things are drawn after a sequence with these `codes`. */
function after(before: Look, codes: readonly number[]): Look {
  let look = before
  for (let at = 0; at < codes.length; at += 1) {
    const code = codes[at]!
    if (code === 0) look = PLAIN
    else if (code === 1) look = { ...look, bold: true }
    else if (code === 2) look = { ...look, dim: true }
    else if (code === 3) look = { ...look, italic: true }
    else if (code === 4) look = { ...look, underline: true }
    else if (code === 22) look = { ...look, bold: false, dim: false }
    else if (code === 23) look = { ...look, italic: false }
    else if (code === 24) look = { ...look, underline: false }
    else if (code >= 30 && code <= 37) look = { ...look, color: numbered(code - 30) }
    else if (code >= 90 && code <= 97) look = { ...look, color: numbered(code - 90 + 8) }
    else if (code === 39) look = { ...look, color: null }
    else if (code >= 40 && code <= 47) look = { ...look, background: numbered(code - 40) }
    else if (code >= 100 && code <= 107) look = { ...look, background: numbered(code - 100 + 8) }
    else if (code === 49) look = { ...look, background: null }
    else if (code === 38 || code === 48) {
      const [kind, ...values] = codes.slice(at + 1)
      const color =
        kind === 5
          ? numbered(values[0] ?? 0)
          : exact(values[0] ?? 0, values[1] ?? 0, values[2] ?? 0)
      look = code === 38 ? { ...look, color } : { ...look, background: color }
      at += kind === 5 ? 2 : 4
    }
  }
  return look
}

/**
 * What a program printed for a terminal, in the pieces it colored: a text
 * with the sequences for that in it (see `colored`).
 */
export function coloredPieces(text: string): ColoredPiece[] {
  const pieces: ColoredPiece[] = []
  let look = PLAIN
  let from = 0
  const add = (piece: string) => {
    const shown = piece.replace(REST, '')
    if (shown !== '') pieces.push({ text: shown, ...look })
  }
  for (const match of text.matchAll(SEQUENCE)) {
    add(text.slice(from, match.index))
    look = after(look, match[1]!.split(';').map(Number))
    from = match.index + match[0].length
  }
  add(text.slice(from))
  return pieces
}

/** The same as a text alone. */
export function withoutColors(text: string): string {
  return coloredPieces(text)
    .map((piece) => piece.text)
    .join('')
}
