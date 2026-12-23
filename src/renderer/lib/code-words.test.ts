// Vite gives the scripts as their text, which the rule does not know of.
/* oxlint-disable import/default */
import { afterEach, expect, it } from 'vitest'
import findBar from '../../../node_modules/@pierre/diffs/dist/editor/searchPanel.js?raw'
import noLastLineBreak from '../../../node_modules/@pierre/diffs/dist/utils/createNoNewlineElement.js?raw'
import separator from '../../../node_modules/@pierre/diffs/dist/utils/createSeparator.js?raw'
import { DEFAULT_LANGUAGE } from '../../shared/i18n/languages'
import { setLanguage } from '../../shared/i18n/set-language'
import { codeWords } from './code-words'

afterEach(() => setLanguage(DEFAULT_LANGUAGE))

/** The words a script of Pierre's puts on what it draws. */
function wordsOf(script: string): string[] {
  const said =
    /(?:label|placeholder|textContent): "([^"]+)"|(?:makeToggle\("[^"]+", |createTextNodeElement\()"([^"]+)"/g
  return [...script.matchAll(said)].map(([, named, drawn]) => named ?? drawn!)
}

const WORDS = [findBar, separator, noLastLineBreak].flatMap(wordsOf)

it('knows all the words Pierre draws', () => {
  expect(WORDS).toEqual(expect.arrayContaining(['Search', 'Match Case', 'Close', 'Expand all']))
  expect(WORDS.filter((words) => codeWords(words) === null)).toEqual([])
})

it('leaves the words as they are in English', () => {
  const said = [...WORDS, '1 unmodified line', '36 unmodified lines', '11 results', '2 of 11']
  expect(said.map(codeWords)).toEqual(said)
})

it('puts the words, with their numbers, in the language of the interface, once', async () => {
  await setLanguage('zh-CN')
  expect(['1 unmodified line', '36 unmodified lines'].map(codeWords)).toEqual([
    '1 行未更改',
    '36 行未更改',
  ])
  expect(['11 results', '2 of 11', 'No results'].map(codeWords)).toEqual([
    '11 个结果',
    '2/11',
    '无结果',
  ])
  expect(['36 行未更改', '2/11', 'const total = 1'].map(codeWords)).toEqual([null, null, null])
})
