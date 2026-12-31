import { expect, it } from 'vitest'
import { eventsAfterRows, NOTHING_AFTER_ROWS, type AfterRows } from './after-rows'
import { EMPTY_CHAT_VIEW, withChatViewEvent, type ChatViewContent } from './chat-view'

/** A chat view that is told what comes after the rows each time there is something new of that. */
function startView() {
  const told = { ...NOTHING_AFTER_ROWS }
  let content: ChatViewContent = EMPTY_CHAT_VIEW
  return {
    content: () => content,
    /** What it is told once there is `more`, and nothing else. */
    has(more: Partial<AfterRows>) {
      const { answers: _answers, ...nothing } = NOTHING_AFTER_ROWS
      const events = eventsAfterRows(told, { ...nothing, ...more })
      content = events.reduce(withChatViewEvent, content)
      return events
    },
  }
}

it('tells what an agent thinks and writes by what there is more of it, and that it is no more', () => {
  const view = startView()
  const thinks = (text: string, more: object = {}) =>
    view.has({ thought: { id: 't1', text, began: 5, ...more } })
  // Also before it told any of it.
  expect(thinks('')).toEqual([{ type: 'thought', id: 't1', from: 0, text: '', began: 5 }])
  expect(thinks('Let me')).toMatchObject([{ from: 0, text: 'Let me' }])
  expect(thinks('Let me see')).toMatchObject([{ from: 6, text: ' see' }])
  expect(thinks('Let me see')).toEqual([])
  expect(thinks('Let me see', { ended: 9 })).toMatchObject([{ from: 10, text: '', ended: 9 }])
  expect(view.content().thought).toEqual({ id: 't1', text: 'Let me see', began: 5, ended: 9 })

  expect(view.has({ answer: { key: 'a1', text: 'I look' } })).toEqual([
    { type: 'thought', id: null, from: 0, text: '' },
    { type: 'answer', id: 1, from: 0, text: 'I look' },
  ])
  // One that was put in other words on the way.
  expect(view.has({ answer: { key: 'a1', text: 'I will' } })).toEqual([
    { type: 'answer', id: 1, from: 2, text: 'will' },
  ])
  expect(view.content()).toMatchObject({ thought: null, answer: { id: 1, text: 'I will' } })
  expect(view.has({})).toEqual([{ type: 'answer', id: null, from: 0, text: '' }])
  expect(view.has({})).toEqual([])
})

it('tells one apart from the one before, however alike they are', () => {
  const view = startView()
  view.has({ thought: { id: 't1', text: 'Let me see' }, answer: { key: 'a1', text: 'So' } })
  const events = view.has({
    thought: { id: 't2', text: 'Let me see' },
    answer: { key: 'a2', text: 'So' },
  })
  expect(events).toEqual([
    { type: 'thought', id: 't2', from: 0, text: 'Let me see' },
    { type: 'answer', id: 2, from: 0, text: 'So' },
  ])
})

it('tells of the calls being written, and what waits to be read, as that changes', () => {
  const view = startView()
  const call = { id: 'c1', name: 'bash', input: {}, began: 5 }
  const calls = [call]
  expect(view.has({ calls })).toEqual([{ type: 'calls', uses: calls }])
  expect(view.has({ calls: [{ ...call }] })).toEqual([])
  const written = [{ ...call, input: { command: 'ls' } }]
  const queued = ['And this', 'and that']
  expect(view.has({ calls: written, queued })).toEqual([
    { type: 'calls', uses: written },
    { type: 'queued', texts: queued, retractable: 0 },
  ])
  expect(view.content()).toMatchObject({ calls: written, queued, retractable: 0 })
  // Also where only how many of them can be taken back is another.
  expect(view.has({ calls: written, queued, retractable: 1 })).toEqual([
    { type: 'queued', texts: queued, retractable: 1 },
  ])
  expect(view.content()).toMatchObject({ queued, retractable: 1 })
  expect(view.has({})).toEqual([
    { type: 'calls', uses: [] },
    { type: 'queued', texts: [], retractable: 0 },
  ])
})
