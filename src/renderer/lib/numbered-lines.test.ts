import { describe, expect, it } from 'vitest'
import { shortened } from '../../shared/conversation-parts'
import { numberedLines } from './numbered-lines'

describe('numberedLines', () => {
  it('tells the lines of a file from their numbers', () => {
    expect(numberedLines('1\tconst a = 1\n2\t\n3\t\treturn')).toEqual({
      numbers: ['1', '2', '3'],
      text: 'const a = 1\n\n\treturn',
    })
    // As `cat -n` has them.
    expect(numberedLines('     9\tone\n    10\ttwo')).toEqual({
      numbers: ['9', '10'],
      text: 'one\ntwo',
    })
    // As OpenCode has them.
    expect(numberedLines('9: a: 1\n10: b')).toEqual({ numbers: ['9', '10'], text: 'a: 1\nb' })
  })

  it('leaves out what comes after the end of the last line, whose number may be all of it', () => {
    expect(numberedLines('1\tone\n2\t')).toEqual({ numbers: ['1'], text: 'one' })
    expect(numberedLines('1\tone\n2')).toEqual({ numbers: ['1'], text: 'one' })
    // The last line is empty itself.
    expect(numberedLines('1: one\n2: \n3:')).toEqual({ numbers: ['1', '2'], text: 'one\n' })
    expect(numberedLines('1\t')).toEqual({ numbers: ['1'], text: '' })
  })

  it('takes a file that was too long to be shown whole', () => {
    const file = Array.from({ length: 4_000 }, (_, index) => `${index + 1}\tline ${index}`)
    const { numbers, text } = numberedLines(shortened(file.join('\n')))!
    const cut = numbers.indexOf('')
    // Whole lines alone, on both sides of the cut.
    const shown = text.split('\n').map((line, index) => `${numbers[index]}\t${line}`)
    expect(shown.slice(0, cut)).toEqual(file.slice(0, cut))
    expect(shown.slice(cut + 1)).toEqual(file.slice(cut + 1 - shown.length))
    expect(shown[cut]).toBe('\t…')
  })

  it('leaves any other text as it is', () => {
    expect(numberedLines('const a = 1')).toBeNull()
    expect(numberedLines('1\tone\nand more')).toBeNull()
    expect(numberedLines('12:30 at the owl')).toBeNull()
    expect(numberedLines('')).toBeNull()
  })
})
