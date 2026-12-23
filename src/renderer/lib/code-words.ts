import { messages } from '../../shared/i18n/messages'

/**
 * Pierre's code views and diffs draw a few words of their own, in English
 * alone: how many lines a diff leaves out, that a file ends without a line
 * break, and what the bar ⌘F opens in a file says. These put them in the
 * interface's language in the shadow root they are drawn in, each as the
 * `onPostRender` of a view, which runs whenever the view has drawn.
 */

/** Words of Pierre's in the interface's language; `null` for any others. */
export function codeWords(said: string): string | null {
  const { common, files } = messages()
  const { diff, find } = files
  const [, unmodified] = /^(\d+) unmodified lines?$/.exec(said) ?? []
  if (unmodified !== undefined) return diff.unmodified(Number(unmodified))
  const [, results] = /^(\d+) results$/.exec(said) ?? []
  if (results !== undefined) return find.results(Number(results))
  const [, index, count] = /^(\d+) of (\d+)$/.exec(said) ?? []
  if (index !== undefined) return find.match(Number(index), Number(count))
  switch (said) {
    case 'Expand all':
      return diff.expandAll
    case 'No newline at end of file':
      return diff.noLastLineBreak
    case 'Search':
      return find.search
    case 'No results':
      return find.none
    case 'Match Case':
      return find.matchCase
    case 'Whole Word':
      return find.wholeWord
    case 'Regexp':
      return find.regexp
    case 'Previous':
      return find.previous
    case 'Next':
      return find.next
    case 'Toggle Replace':
      return find.toggleReplace
    case 'Replace':
      return find.replace
    case 'Replace All':
      return find.replaceAll
    case 'Close':
      return common.close
    default:
      return null
  }
}

/** Puts the words of an element, which holds nothing else, in the interface's language. */
function translateText(element: Element): void {
  const said = element.textContent
  const words = codeWords(said)
  if (words !== null && words !== said) element.textContent = words
}

const DIFF_WORDS = '[data-unmodified-lines], [data-expand-all-button], [data-no-newline] > span'

/** Puts the words a diff just drew in the interface's language. */
export function translateDiff({ shadowRoot }: HTMLElement): void {
  shadowRoot?.querySelectorAll(DIFF_WORDS).forEach(translateText)
}

const FIND_BAR = '[data-search-panel]'
const FOUND = '[data-matches]'
const NAMED = ['title', 'aria-label', 'placeholder'] as const

/** The shadow roots whose bar is put in the interface's language as it opens. */
const watched = new WeakSet<ShadowRoot>()

/**
 * Puts the bar that looks for text in a file in the interface's language, as
 * it opens over the file's code and as what it found changes: neither draws
 * the file again.
 */
export function translateFindBar({ shadowRoot }: HTMLElement): void {
  if (shadowRoot === null || watched.has(shadowRoot)) return
  watched.add(shadowRoot)
  const observer = new MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      if (target !== shadowRoot) {
        translateText(target as Element)
        continue
      }
      for (const bar of addedNodes) {
        if (!(bar instanceof HTMLElement) || !bar.matches(FIND_BAR)) continue
        for (const name of NAMED) {
          for (const element of bar.querySelectorAll(`[${name}]`)) {
            const words = codeWords(element.getAttribute(name) ?? '')
            if (words !== null) element.setAttribute(name, words)
          }
        }
        const found = bar.querySelector(FOUND)
        if (found === null) continue
        translateText(found)
        observer.observe(found, { childList: true })
      }
    }
  })
  observer.observe(shadowRoot, { childList: true })
}
