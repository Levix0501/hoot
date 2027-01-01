import { describe, expect, it } from 'vitest'
import {
  foldedText,
  passageIn,
  quoteBlock,
  quotedMessage,
  quotesOf,
  withQuote,
  withoutQuote,
} from './chat-quotes'

describe('quoteBlock', () => {
  it('quotes every line, and an empty one as a bare mark', () => {
    expect(quoteBlock('  one\n\n\ntwo  ')).toBe('> one\n>\n> two')
    expect(quoteBlock('   ')).toBe('')
  })
})

describe('quotesOf', () => {
  it('takes the quotes a message opens with, and what it says after them', () => {
    expect(quotesOf('> one\n>\n> two\n\n> again\n\nWhat about this?')).toEqual({
      quotes: ['one\n\ntwo', 'again'],
      rest: 'What about this?',
    })
  })

  it('leaves a message that opens otherwise as it is', () => {
    expect(quotesOf('Look at this:\n> quoted')).toEqual({
      quotes: [],
      rest: 'Look at this:\n> quoted',
    })
    expect(quotesOf('')).toEqual({ quotes: [], rest: '' })
  })

  it('has a message that is only quotes, with nothing said after them', () => {
    expect(quotesOf('> only this')).toEqual({ quotes: ['only this'], rest: '' })
  })
})

describe('withQuote', () => {
  it('puts a passage after the quotes already there, and before what is written', () => {
    expect(withQuote('Please explain.', 'the cache')).toBe('> the cache\n\nPlease explain.')
    expect(withQuote('> the cache\n\nPlease explain.', 'and the lock')).toBe(
      '> the cache\n\n> and the lock\n\nPlease explain.',
    )
  })

  it('quotes the same passage once, and leaves an empty one out', () => {
    const once = withQuote('', 'the cache')
    expect(withQuote(once, 'the cache')).toBe(once)
    expect(withQuote('Hello', '  ')).toBe('Hello')
  })
})

describe('withoutQuote', () => {
  it('takes one quote out and keeps the others, and what is written', () => {
    const message = quotedMessage(['one', 'two'], 'Why?')
    expect(withoutQuote(message, 0)).toBe('> two\n\nWhy?')
    expect(withoutQuote('> only', 0)).toBe('')
  })
})

describe('passageIn', () => {
  it('finds a passage whose white space runs otherwise, the last time it is there', () => {
    expect(passageIn('See the cache.\nAnd the cache again.', 'the  cache')).toEqual({
      start: 19,
      end: 28,
    })
    expect(passageIn('Nothing here', 'cache')).toBeNull()
  })

  it('folds white space and remembers where each character was', () => {
    expect(foldedText('  a\n\nb  ')).toEqual({ text: 'a b', at: [2, 3, 5] })
  })
})
