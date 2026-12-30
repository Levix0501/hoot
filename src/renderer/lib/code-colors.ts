import { getHighlighterIfLoaded, getSharedHighlighter } from '@pierre/diffs'
import { isWideCharacter } from '../terminal/unicode-widths'
import { cn } from './utils'

/** The themes of the code Hoot shows, as in its editor. */
const THEMES = { light: 'pierre-light', dark: 'pierre-dark' } as const

/** Longer code keeps the color of the text around it. */
const MAX_LENGTH = 50_000

type Highlighter = Awaited<ReturnType<typeof getSharedHighlighter>>

/** The characters that lines and boxes are drawn with. */
const DRAWN = /[\u2500-\u259f]/
/** Those which another font may have than that of the code, as wide as it makes them. */
const FOREIGN = /([^\t\r -~\u2500-\u259f]+)/

const characters = new Intl.Segmenter()

/** Whether a text is drawn with characters, so that it only looks right where each is as wide as in a terminal. */
export function isDrawing(text: string): boolean {
  return DRAWN.test(text)
}

/** A line of such a drawing, where each character takes one place, or, as a Chinese one does, two. */
function drawnLine(text: string): (string | Element)[] {
  return text.split(FOREIGN).flatMap((piece, index): (string | Element)[] => {
    if (index % 2 === 0) return [piece]
    return Array.from(characters.segment(piece), ({ segment }) => {
      const isWide = isWideCharacter(segment.codePointAt(0)!) || segment.includes('\ufe0f')
      const place = document.createElement('span')
      place.className = cn('inline-block text-center', isWide ? 'w-[2ch]' : 'w-[1ch]')
      place.textContent = segment
      return place
    })
  })
}

/** The lines of code, each in an element of its own. */
function lineElements(code: string, isDrawn: boolean): Element[] {
  return code.split('\n').map((text) => {
    const line = document.createElement('span')
    line.className = 'line'
    line.append(...(isDrawn ? drawnLine(text) : [text]))
    return line
  })
}

/** Shows lines in an element, each but the last with its break in it, so that a copy of them has all of these, however they are laid out. */
function showLines(element: HTMLElement, lines: Element[]): void {
  for (const line of lines.slice(0, -1)) line.append('\n')
  element.replaceChildren(...lines)
}

/**
 * Shows code in an element, each line in one of its own, `.line`, and in the
 * colors of `language`, by its name or a file's ending: at once where Hoot has
 * loaded that, or else as soon as it has, unless the element shows other code
 * by then. Code in a language it does not know, or in none, has no colors.
 * Each color comes in both themes, as the variables `--code-light` and
 * `--code-dark` of what has it.
 */
export function showCode(element: HTMLElement, code: string, language: string | null): void {
  showLines(element, lineElements(code, language === null && isDrawing(code)))
  if (language === null || code === '' || code.length > MAX_LENGTH) return
  const color = (highlighter: Highlighter) => {
    const html = highlighter.codeToHtml(code, {
      lang: language,
      themes: THEMES,
      defaultColor: false,
      cssVariablePrefix: '--code-',
    })
    const template = document.createElement('template')
    template.innerHTML = html
    showLines(element, [...template.content.querySelectorAll('.line')])
  }
  const loaded = getHighlighterIfLoaded({ theme: THEMES, lang: language })
  if (loaded !== undefined) {
    color(loaded)
    return
  }
  getSharedHighlighter({ themes: Object.values(THEMES), langs: [language] })
    .then((highlighter) => {
      if (element.textContent === code) color(highlighter)
    })
    .catch(() => {
      // A language nobody has the words of, as `mermaid` may be.
    })
}
