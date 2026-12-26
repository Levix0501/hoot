import { describe, expect, it } from 'vitest'
import { questionFor, translationsIn } from './question'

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
