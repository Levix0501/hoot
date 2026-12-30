// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'

vi.mock('@pierre/diffs', () => ({}))

const { showCode } = await import('./code-colors')

/** Code as it shows: each character of its lines that has a place of its own, with how wide that is. */
function places(code: string, language: string | null): [string, string][] {
  const element = document.createElement('code')
  showCode(element, code, language)
  expect(element.textContent).toBe(code)
  return [...element.querySelectorAll('.line span')].map((place) => [
    place.textContent!,
    /w-\[(\dch)\]/.exec(place.className)![1]!,
  ])
}

it('gives each character of what is drawn with them as much place as a terminal does', () => {
  expect(places('┌──────┐\n│ 你 → │\n└──────┘', null)).toEqual([
    ['你', '2ch'],
    ['→', '1ch'],
  ])
  expect(places('你 → me', null)).toEqual([])
})
