import { getHighlighterIfLoaded, getSharedHighlighter } from '@pierre/diffs'

/** The themes of the code Hoot shows, as in its editor. */
const THEMES = { light: 'pierre-light', dark: 'pierre-dark' } as const

/** Longer code keeps the color of the text around it. */
const MAX_LENGTH = 50_000

type Highlighter = Awaited<ReturnType<typeof getSharedHighlighter>>

/**
 * Colors the code an element shows, in a language by its name or a file's
 * ending: at once where Hoot has loaded the language, or else as soon as it
 * has, unless the element shows other code by then. Code in a language it
 * does not know stays as it is. Each color comes in both themes, as the
 * variables `--code-light` and `--code-dark` of what has it.
 */
export function colorCode(element: HTMLElement, language: string): void {
  const code = element.textContent
  if (code === '' || code.length > MAX_LENGTH) return
  const color = (highlighter: Highlighter) => {
    const html = highlighter.codeToHtml(code, {
      lang: language,
      themes: THEMES,
      defaultColor: false,
      cssVariablePrefix: '--code-',
    })
    const template = document.createElement('template')
    template.innerHTML = html
    const colored = template.content.querySelector('code')
    if (colored !== null) element.replaceChildren(...colored.childNodes)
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
