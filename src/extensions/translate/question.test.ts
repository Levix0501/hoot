import { describe, expect, it } from 'vitest'
import { questionFor, questionForSelected, translationIn, translationsIn } from './question'

const TEXTS = ['Hello, <1>world</1>.', 'Bye.', 'See `a &lt; b`.']

describe('questionFor', () => {
  it('has each text with its place, after what is asked', () => {
    const question = questionFor({ texts: TEXTS, target: 'zh-Hans', title: ' My\n  page ' })
    expect(question).toMatch(/^Translate each text below into Simplified Chinese\b/)
    expect(question).toContain("The page's title: My page\n")
    expect(
      question.endsWith(
        '\n\n<t id="0">Hello, <1>world</1>.</t>\n<t id="1">Bye.</t>\n<t id="2">See `a &lt; b`.</t>',
      ),
    ).toBe(true)
  })

  it('names no title where the page has none', () => {
    expect(questionFor({ texts: TEXTS, target: 'fr', title: ' ' })).not.toContain('title')
  })
})

describe('questionForSelected', () => {
  it('has the text by itself, after the passage it is part of', () => {
    const question = questionForSelected({
      text: 'bank',
      around: 'The bank was steep.',
      target: 'zh-Hans',
      title: 'A walk',
    })
    expect(question).toMatch(/^Translate the text below into Simplified Chinese\b/)
    expect(question).toContain("The page's title: A walk\n")
    expect(question).toContain('Give it the meaning it has there: The bank was steep.\n')
    expect(question.endsWith('\n\n<t id="0">bank</t>')).toBe(true)
  })

  it('names no passage for a text that is one', () => {
    const question = questionForSelected({ text: 'Long.', target: 'fr', title: '' })
    expect(question).not.toMatch(/passage|title/)
  })
})

const read = (answer: string) => translationIn(answer, 'The river.\n\nThe bank.')

describe('translationIn', () => {
  it('reads as much of the one translation as there is', () => {
    expect(read('')).toBe('')
    expect(read('<t id="0"')).toBe('')
    expect(read('<t id="0">河')).toBe('河')
    expect(read('<t id="0">河流。\n\n河岸。</')).toBe('河流。\n\n河岸。')
    expect(read('Here it is: <t id="0">河流。\n\n河岸。</t>')).toBe('河流。\n\n河岸。')
    expect(read('I cannot help with that.')).toBe('')
  })

  it('leaves tags that are part of the text', () => {
    expect(translationIn('<t id="0"><b>河岸</b></t>', '<b>bank</b>')).toBe('<b>河岸</b>')
    expect(translationIn('<t id="0"><b>河岸</', '<b>bank</b>')).toBe('<b>河岸')
  })
})

describe('translationsIn', () => {
  it('reads the translations there are of an answer, also of one still being written', () => {
    const answer =
      'Here they are:\n<t id="0">\n你好，<1>世界</1>。\n</t>\n<t id="1">再见。</t>\n<t id="2">见'
    expect(translationsIn(answer, TEXTS)).toEqual(
      new Map([
        [0, '你好，<1>世界</1>。'],
        [1, '再见。'],
      ]),
    )
    expect(translationsIn('I cannot help with that.', TEXTS)).toEqual(new Map())
  })

  it('takes tags as models write them too, and leaves out one of no text', () => {
    expect(translationsIn('<T ID=\'1\'>再见。</T><t id=0>你好</t ><t id="7">?</t>', TEXTS)).toEqual(
      new Map([
        [1, '再见。'],
        [0, '你好'],
      ]),
    )
  })

  it('reads a text a model wrote as HTML, unless the original is so', () => {
    const answer = '<t id="1">a &lt; b &amp;&amp; c&#39;s &amp;lt;</t><t id="2">见 `a &lt; b`。</t>'
    expect(translationsIn(answer, TEXTS)).toEqual(
      new Map([
        [1, "a < b && c's &lt;"],
        [2, '见 `a &lt; b`。'],
      ]),
    )
  })
})
