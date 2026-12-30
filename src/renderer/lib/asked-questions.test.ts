import { describe, expect, it } from 'vitest'
import type { AskedQuestion } from '../../shared/chat-view'
import {
  answersOf,
  begin,
  nextOf,
  offered,
  picked,
  startOf,
  written,
  type Progress,
} from './asked-questions'

const question = (
  text: string,
  labels: string[],
  more: Partial<AskedQuestion> = {},
): AskedQuestion => ({
  question: text,
  header: '',
  options: labels.map((label) => ({ label, description: '', preview: null })),
  several: false,
  ...more,
})
const COLOR = question('Which color?', ['Red', 'Blue'])
const SIZES = question('Which sizes?', ['S', 'M', 'L'], { several: true })
const WHY = question('Why?', [])
const QUESTIONS = [COLOR, SIZES, WHY]

const START = begin(7, QUESTIONS)
/** The user picks these answers of question `at`, one after the other. */
const pick = (progress: Progress, at: number, ...labels: string[]) =>
  labels.reduce((now, label) => picked(QUESTIONS, now, label), { ...progress, at })
/** They write this to the question they are at. */
const own = (progress: Progress, words: string) => written(QUESTIONS, progress, words)
const answers = (progress: Progress) => answersOf(QUESTIONS, progress)

it('shows an answer without its marks, and what says that the agent would pick it', () => {
  expect(offered('**Blue** (Recommended)')).toEqual({ text: 'Blue', isRecommended: true })
  expect(offered('蓝色（推荐）')).toEqual({ text: '蓝色', isRecommended: true })
  const named = 'Recommended (old)'
  expect(offered(named)).toEqual({ text: named, isRecommended: false })
})

describe('what the user answers', () => {
  it('is one of what a question offers, or several in their order', () => {
    expect([START.at, answers(START)]).toEqual([0, ['', '', '']])
    const blue = pick(START, 0, 'Red', 'Blue')
    expect(answers(blue)).toEqual(['Blue', '', ''])
    expect(answers(pick(blue, 1, 'L', 'S', 'M', 'L'))).toEqual(['Blue', 'S, M', ''])
  })

  it('can be their own words, in place of the one they picked or with several', () => {
    const red = pick(START, 0, 'Red')
    expect(answers(own(red, ' Green '))[0]).toBe('Green')
    expect(answers(pick(own(red, 'Green'), 0, 'Blue'))[0]).toBe('Blue')
    // They have yet to write any.
    expect(answers(own(red, ' '))[0]).toBe('Red')
    expect(answers(own(pick(START, 1, 'S'), 'XL'))[1]).toBe('S, XL')
  })

  it('leads to the next question without an answer, or past the last, to where all are given', () => {
    expect(nextOf(QUESTIONS, pick(START, 0, 'Red'))).toBe(1)
    expect(nextOf(QUESTIONS, { ...pick(START, 1, 'S'), at: 0 })).toBe(2)
    expect(nextOf(QUESTIONS, { ...START, at: 2 })).toBe(3)
  })

  it('is picked already where the agent says so, and is where the keys start', () => {
    const model = question('Which model?', ['Small', 'Big'], { current: 'Big' })
    const { given } = begin(1, [model])
    expect(startOf(model, given[0]!)).toBe(1)
    expect(startOf(COLOR, START.given[0]!)).toBe(0)
    expect(startOf(COLOR, own(START, 'Green').given[0]!)).toBeNull()
  })
})
