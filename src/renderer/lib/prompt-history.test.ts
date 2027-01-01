// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EMPTY_CHAT_VIEW, type ChatViewRow } from '../../shared/chat-view'
import {
  canMovePromptHistory,
  promptHistory,
  recalledAt,
  stepPromptHistory,
  type PromptHistoryMove,
} from './prompt-history'
import type { ChatView, Rewind } from '../store/chat-view-store'

const row = (id: string, text: string, role: ChatViewRow['role'] = 'user'): ChatViewRow => ({
  id,
  role,
  text,
})

function view(more: Partial<ChatView> & { told?: readonly ChatViewRow[] | null } = {}): ChatView {
  const { told = [], ...rest } = more
  return {
    tool: 'claude',
    starting: null,
    railClosingAt: null,
    rows: 400,
    sending: [],
    retracted: [],
    added: [],
    said: [],
    answered: null,
    replaced: null,
    ...rest,
    content: { ...EMPTY_CHAT_VIEW, rows: told, earlier: false, ...rest.content },
  }
}

const move = (more: Partial<PromptHistoryMove> = {}): PromptHistoryMove => ({
  browsing: false,
  key: 'ArrowUp',
  alone: true,
  collapsed: true,
  atStart: true,
  onFirstLine: true,
  onLastLine: true,
  disabled: false,
  ...more,
})

describe('promptHistory', () => {
  it('lists the user messages of the conversation, oldest first', () => {
    expect(
      promptHistory(
        view({
          told: [
            row('1', 'First'),
            row('a', 'Let me look.', 'assistant'),
            row('2', 'Second'),
            row('3', 'Third'),
          ],
        }),
      ),
    ).toEqual([
      { id: '1', text: 'First' },
      { id: '2', text: 'Second' },
      { id: '3', text: 'Third' },
    ])
  })

  it('skips empty messages, and keeps one of two the same in a row', () => {
    expect(
      promptHistory(
        view({
          told: [row('1', 'Go'), row('2', '   '), row('3', 'Go'), row('4', 'Go'), row('5', 'Next')],
        }),
      ),
    ).toEqual([
      { id: '1', text: 'Go' },
      { id: '5', text: 'Next' },
    ])
  })

  it('leaves out messages after a rewind, which the shown conversation hides', () => {
    const rewind: Rewind = { id: '2', text: 'Second', draft: 'Second', last: '3' }
    expect(
      promptHistory(
        view({ told: [row('1', 'First'), row('2', 'Second'), row('3', 'Third')] }),
        rewind,
      ),
    ).toEqual([{ id: '1', text: 'First' }])
  })

  it('puts messages still on their way, then those queued, after the conversation', () => {
    expect(
      promptHistory(
        view({
          told: [row('1', 'First')],
          sending: [
            { id: 7, text: 'On its way', waits: false },
            { id: 8, text: 'And this', waits: true },
          ],
          content: { ...EMPTY_CHAT_VIEW, rows: [row('1', 'First')], queued: ['Waiting', 'Also'] },
        }),
      ),
    ).toEqual([
      { id: '1', text: 'First' },
      { id: 'sending:7', text: 'On its way' },
      { id: 'sending:8', text: 'And this' },
      { id: 'queued:0:Waiting', text: 'Waiting' },
      { id: 'queued:1:Also', text: 'Also' },
    ])
  })

  it('does not list a message on its way that the conversation already has', () => {
    expect(
      promptHistory(
        view({
          told: [row('1', 'First'), row('2', 'On its way')],
          sending: [{ id: 7, text: 'On its way', waits: false }],
        }),
      ),
    ).toEqual([
      { id: '1', text: 'First' },
      { id: '2', text: 'On its way' },
    ])
  })

  it('keeps a picture or a quote, whose text is not empty', () => {
    expect(
      promptHistory(
        view({
          told: [row('1', '@/me/a.png'), row('2', '> only this')],
        }),
      ),
    ).toEqual([
      { id: '1', text: '@/me/a.png' },
      { id: '2', text: '> only this' },
    ])
  })

  it('leaves out a queued message that is being taken back', () => {
    expect(
      promptHistory(
        view({
          told: [row('1', 'First')],
          retracted: ['Waiting'],
          content: {
            ...EMPTY_CHAT_VIEW,
            rows: [row('1', 'First')],
            queued: ['Waiting', 'Also'],
            retractable: 2,
          },
        }),
      ),
    ).toEqual([
      { id: '1', text: 'First' },
      { id: 'queued:0:Also', text: 'Also' },
    ])
  })
})

describe('recalledAt', () => {
  const entries = [
    { id: '1', text: 'First' },
    { id: '2', text: 'Second' },
  ]

  it('finds the entry by id, or by its text once the id has changed', () => {
    expect(recalledAt(entries, { id: '2', text: 'Second' })).toBe(1)
    expect(recalledAt(entries, { id: 'sending:7', text: 'Second' })).toBe(1)
    expect(recalledAt(entries, { id: 'queued:1:Second', text: 'Second' })).toBe(1)
    expect(recalledAt(entries, { id: 'gone', text: 'Missing' })).toBe(-1)
  })
})

describe('canMovePromptHistory', () => {
  it('enters history with Up at the start of the draft', () => {
    expect(canMovePromptHistory(move())).toBe(true)
  })

  it('leaves Up in the middle of a draft to the caret', () => {
    expect(canMovePromptHistory(move({ atStart: false, onFirstLine: true }))).toBe(false)
  })

  it('does not enter history with Down, a modifier, a range, or a disabled box', () => {
    expect(canMovePromptHistory(move({ key: 'ArrowDown' }))).toBe(false)
    expect(canMovePromptHistory(move({ alone: false }))).toBe(false)
    expect(canMovePromptHistory(move({ collapsed: false }))).toBe(false)
    expect(canMovePromptHistory(move({ disabled: true }))).toBe(false)
  })

  it('walks history while browsing, on the first line up and the last line down', () => {
    expect(canMovePromptHistory(move({ browsing: true, onFirstLine: true }))).toBe(true)
    expect(canMovePromptHistory(move({ browsing: true, key: 'ArrowDown', onLastLine: true }))).toBe(
      true,
    )
    expect(canMovePromptHistory(move({ browsing: true, onFirstLine: false }))).toBe(false)
    expect(
      canMovePromptHistory(move({ browsing: true, key: 'ArrowDown', onLastLine: false })),
    ).toBe(false)
  })
})

describe('stepPromptHistory', () => {
  it('starts at the newest, walks, and leaves past the newest', () => {
    expect(stepPromptHistory(null, 3, 'ArrowUp')).toBe(2)
    expect(stepPromptHistory(2, 3, 'ArrowUp')).toBe(1)
    expect(stepPromptHistory(0, 3, 'ArrowUp')).toBe(0)
    expect(stepPromptHistory(1, 3, 'ArrowDown')).toBe(2)
    expect(stepPromptHistory(2, 3, 'ArrowDown')).toBe(null)
    expect(stepPromptHistory(null, 0, 'ArrowUp')).toBe(null)
  })
})
