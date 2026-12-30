import { describe, expect, it } from 'vitest'
import type { ChatViewItem } from '../../shared/chat-view'
import { exchangesOf, sharesInSight } from './exchanges'

const message = (id: string): ChatViewItem => ({ kind: 'message', id, text: `ask ${id}` })
const prose = (id: string): ChatViewItem => ({ kind: 'prose', id, text: `say ${id}` })
const plan = (text: string): ChatViewItem => ({ kind: 'plan', id: 'p', text, approved: false })

describe('exchangesOf', () => {
  it('has each message of the user, with what the agent wrote last before the next', () => {
    const calls: ChatViewItem = { kind: 'calls', id: 'c', calls: [] }
    const items = [message('1'), prose('a'), calls, prose('b'), calls, message('2'), prose('c')]
    expect(exchangesOf(items)).toEqual([
      { id: '1', message: 'ask 1', answer: 'say b' },
      { id: '2', message: 'ask 2', answer: 'say c' },
    ])
  })

  it('has a message that is not answered yet, and leaves out what came before the first', () => {
    expect(exchangesOf([prose('a'), message('1'), { kind: 'stopped', id: 's' }])).toEqual([
      { id: '1', message: 'ask 1', answer: '' },
    ])
    expect(exchangesOf([prose('a')])).toEqual([])
  })

  it('has a plan as what the agent wrote, once there is some of it', () => {
    const [none, some] = [plan(''), plan('# Plan')].map((last) => [message('1'), prose('a'), last])
    expect(exchangesOf(none!)[0]!.answer).toBe('say a')
    expect(exchangesOf(some!)[0]!.answer).toBe('# Plan')
  })
})

describe('sharesInSight', () => {
  // Parts of 100, 1000 and 50, in a page that has room for 200.
  const starts = [0, 100, 1100]
  const at = (from: number) => sharesInSight(starts, 1150, from, from + 200)

  it('counts a part as whole once all of it shows, or as much as there is room for', () => {
    expect(at(0)).toEqual([1, 0.5, 0])
    expect(at(100)).toEqual([0, 1, 0])
    expect(at(500)).toEqual([0, 1, 0])
    expect(at(950)).toEqual([0, 0.75, 1])
  })

  it('goes over from a part to the next one little by little', () => {
    expect(at(25)[0]).toBeCloseTo(0.75)
    expect(at(25)[1]).toBeCloseTo(0.625)
    expect(at(910)[2]).toBeCloseTo(0.2)
  })

  it('has nothing in sight of a part without a height, or in a page without room', () => {
    expect(sharesInSight([0, 100, 100], 200, 0, 200)).toEqual([1, 0, 1])
    expect(sharesInSight([0, 100], 200, 50, 50)).toEqual([0, 0])
  })
})
