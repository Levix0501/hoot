import { describe, expect, it } from 'vitest'
import { partsFrom, tagOf, withoutTags } from './tags'

describe('tagOf', () => {
  it('has what tells what it is, where something does', () => {
    expect(tagOf(1, 'npm run')).toBe('<1>npm run</1>')
    expect(tagOf(12, null)).toBe('<12/>')
  })
})

describe('partsFrom', () => {
  it('reads back what stays as it is, wherever it is in the translation', () => {
    expect(partsFrom('Run <1>npm run</1> for <2/>.', 2)).toEqual(['Run ', 1, ' for ', 2, '.'])
    expect(partsFrom('<2/>要运行<1>npm run</1>', 2)).toEqual([2, '要运行', 1])
    expect(partsFrom('<1></1><1>npm run</1>', 1)).toEqual([1, 1])
    expect(partsFrom('Nothing', 0)).toEqual(['Nothing'])
    expect(partsFrom('', 0)).toEqual([])
  })

  it('takes a tag as models write it too, and leaves what is none alone', () => {
    expect(partsFrom('a <1 /> b <2 >c\nd</2 >', 2)).toEqual(['a ', 1, ' b ', 2])
    expect(partsFrom('1 < 2, <b>bold</b> and x<3', 3)).toEqual(['1 < 2, <b>bold</b> and x<3'])
  })

  it('gives the words of a tag that is broken, or of nothing there', () => {
    expect(partsFrom('Run <1>npm run, then <2/>.', 2)).toEqual(['Run npm run, then ', 2, '.'])
    expect(partsFrom('Run npm run</1>.', 1)).toEqual(['Run npm run.'])
    expect(partsFrom('Run <3>npm run</3><0/>.', 2)).toEqual(['Run npm run.'])
  })
})

describe('withoutTags', () => {
  it('has what is in the tags', () => {
    expect(withoutTags('Run <1>npm run</1> for <2/>.')).toBe('Run npm run for .')
  })
})
