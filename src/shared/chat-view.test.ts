import { describe, expect, it } from 'vitest'
import {
  claudeHasChatView,
  codexHasChatView,
  EMPTY_CHAT_VIEW,
  matchingCommands,
  unsaidNotices,
  withChatViewEvent,
  type ChatViewEvent,
  type ChatViewNotice,
  type ChatViewRow,
} from './chat-view'

it('is there for a Claude Code new enough for its plugin, by its version', () => {
  for (const version of ['2.1.339', '2.1.400', '3.0.0']) {
    expect(claudeHasChatView(version)).toBe(true)
  }
  for (const version of ['2.1.338', '1.0.0', '', 'unknown', null]) {
    expect(claudeHasChatView(version)).toBe(false)
  }
})

it('is there for a Codex new enough to be attached to a server of its own, by its version', () => {
  for (const version of ['0.178.0', '0.180.0', '1.0.0']) {
    expect(codexHasChatView(version)).toBe(true)
  }
  for (const version of ['0.177.2', '0.178.0-alpha.3', '', 'unknown', null]) {
    expect(codexHasChatView(version)).toBe(false)
  }
})

it('finds a command by its name, by how it starts, then by any part of it if it is to', () => {
  const commands = ['autocompact', 'planner', 'compact', 'hoot:Plan-it', 'plan'].map((name) => ({
    name,
    description: '',
  }))
  const found = (typed: string, anywhere = true) =>
    matchingCommands(commands, typed, anywhere).map(({ name }) => name)
  expect(found('')).toEqual(['autocompact', 'planner', 'compact', 'hoot:Plan-it', 'plan'])
  expect(found('Plan')).toEqual(['plan', 'planner', 'hoot:Plan-it'])
  expect(found('comp')).toEqual(['compact', 'autocompact'])
  expect(found('nothing')).toEqual([])
  expect(found('plan', false)).toEqual(['plan', 'planner'])
  expect(found('it', false)).toEqual([])
})

const row = (id: string): ChatViewRow => ({ id, role: 'user', text: id })
const piece = (id: number | null, from: number, text: string): ChatViewEvent => ({
  type: 'answer',
  id,
  from,
  text,
})
/** What a chat view knows once it is told `events`. */
const after = (...events: ChatViewEvent[]) => events.reduce(withChatViewEvent, EMPTY_CHAT_VIEW)

describe('withChatViewEvent', () => {
  it('adds the rows that follow, and takes all anew in place of those before', () => {
    const first: ChatViewEvent = { type: 'rows', rows: [row('1')], reset: true, earlier: true }
    const next: ChatViewEvent = { type: 'rows', rows: [row('2')], reset: false, earlier: false }
    expect(after(first, next)).toMatchObject({ rows: [row('1'), row('2')], earlier: true })
    const anew: ChatViewEvent = { type: 'rows', rows: [row('3')], reset: true, earlier: false }
    expect(after(first, next, anew)).toMatchObject({ rows: [row('3')], earlier: false })
    // What was being written, and waited, is told again after them.
    const waits: ChatViewEvent = { type: 'queued', texts: ['2'] }
    expect(after(first, piece(1, 0, 'The '), waits, anew)).toMatchObject({
      answer: null,
      queued: [],
    })
  })

  it('puts an answer together from its pieces, until it is among the rows', () => {
    expect(after(piece(1, 0, 'The '), piece(1, 4, 'answer')).answer).toEqual({
      id: 1,
      text: 'The answer',
    })
    // The next one starts anew.
    expect(after(piece(1, 0, 'The '), piece(2, 0, 'Another')).answer).toEqual({
      id: 2,
      text: 'Another',
    })
    expect(after(piece(1, 0, 'The '), piece(null, 0, '')).answer).toBeNull()
  })

  it('has what is warned of beside the conversation as it is now, and in it as a row', () => {
    const [low, old]: ChatViewNotice[] = [
      { level: 'warning', text: 'Low', detail: '' },
      { level: 'error', text: 'Old', detail: '' },
    ]
    const notices = (now: ChatViewNotice[]): ChatViewEvent => ({
      type: 'notices',
      began: [old!],
      now,
    })
    expect(after(notices([low!]), notices([]))).toMatchObject({ began: [old], now: [] })
    const warned: ChatViewRow = { id: 'w', role: 'notice', ...low! }
    const rows: ChatViewEvent = { type: 'rows', rows: [row('1')], reset: true, earlier: false }
    expect(after(rows, { type: 'warned', row: warned }).rows).toEqual([row('1'), warned])
  })

  it('forgets everything as the session can be shown no more, or again', () => {
    const rows: ChatViewEvent = { type: 'rows', rows: [row('1')], reset: true, earlier: false }
    expect(after(rows, { type: 'available', tool: null })).toEqual(EMPTY_CHAT_VIEW)
  })
})

const says = (role: ChatViewRow['role'], text: string, detail?: string): ChatViewRow => ({
  ...row(text),
  role,
  ...(detail !== undefined && { detail }),
})

describe('unsaidNotices', () => {
  const failed: ChatViewNotice = {
    level: 'error',
    text: 'Session failed',
    detail: '\nNo money left.',
  }
  const isUnsaid = (...rows: ChatViewRow[]) => unsaidNotices([failed], rows).length === 1

  it('are those no row has all the words of, however they are broken into lines', () => {
    expect(isUnsaid()).toBe(true)
    expect(isUnsaid(says('assistant', 'The session is over.'))).toBe(true)
    expect(isUnsaid(says('assistant', 'Session\nfailed: no money.'))).toBe(true)
    expect(isUnsaid(says('assistant', 'Session\nfailed No  money left.'))).toBe(false)
    expect(isUnsaid(says('notice', 'Session failed', '\nNo money left.'))).toBe(false)
  })

  it('are not those a notice has the reason of', () => {
    expect(isUnsaid(says('notice', 'No money left.'))).toBe(false)
    // The agent can write of the same.
    expect(isUnsaid(says('assistant', 'No money left.'))).toBe(true)
  })
})
