import { getHighlighterIfLoaded, getSharedHighlighter } from '@pierre/diffs'

/** The themes of the code Hoot shows, as in its editor. */
const THEMES = { light: 'pierre-light', dark: 'pierre-dark' } as const

/** Longer code keeps the color of the text around it. */
const MAX_LENGTH = 50_000

type Highlighter = Awaited<ReturnType<typeof getSharedHighlighter>>

/** The lines of code, each in an element of its own. */
function lineElements(code: string): Element[] {
  return code.split('\n').map((text) => {
    const line = document.createElement('span')
    line.className = 'line'
    line.textContent = text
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
  showLines(element, lineElements(code))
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
