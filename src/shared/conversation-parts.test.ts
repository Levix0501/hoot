import { expect, it } from 'vitest'
import { answerText, pickedIn } from './conversation-parts'

/** A question that offers these answers. */
const offers = (several: boolean, ...labels: string[]) => ({
  options: labels.map((label) => ({ label, description: '', preview: null })),
  several,
})

it('has an answer to a question as one text, and what the user picked and wrote in that again', () => {
  const sizes = offers(true, 'S', 'M, tall', 'L')
  const some = { labels: ['L', 'M, tall'], own: ' or none ' }
  expect(answerText(sizes, some)).toBe('M, tall, L, or none')
  expect(pickedIn(sizes, 'M, tall, L, or none')).toEqual({
    labels: ['M, tall', 'L'],
    own: 'or none',
  })
  const color = offers(false, 'Red', 'Blue')
  expect(pickedIn(color, 'Blue')).toEqual({ labels: ['Blue'], own: '' })
  // A single answer that only starts as one of those.
  expect(pickedIn(color, 'Red, but darker')).toEqual({ labels: [], own: 'Red, but darker' })
  expect(answerText(color, { labels: [], own: '' })).toBe('')
})
