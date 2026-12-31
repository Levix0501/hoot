import { describe, expect, it } from 'vitest'
import {
  EMPTY_CHAT_VIEW,
  matchingCommands,
  unsaidNotices,
  withChatViewEvent,
  type ChatViewEvent,
  type ChatViewNotice,
  type ChatViewRow,
  type ChatViewStatus,
  type PlanMode,
} from './chat-view'
import { claudeHasChatView, codexHasChatView } from './chat-view-versions'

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
const thinks = (
  id: string | null,
  from: number,
  text: string,
  more: { began?: number; ended?: number; before?: number } = {},
): ChatViewEvent => ({ type: 'thought', id, from, text, ...more })
/** What a chat view knows once it is told `events`. */
const after = (...events: ChatViewEvent[]) => events.reduce(withChatViewEvent, EMPTY_CHAT_VIEW)
const offers = (...modes: PlanMode[]): ChatViewEvent => ({ type: 'offered', modes })

const does = (
  status: ChatViewStatus,
  since: number | null,
  turn: string | null = 't',
): ChatViewEvent => ({ type: 'state', status, since, waitingFor: null, turn })
const wrote = (tokens: number): ChatViewEvent => ({ type: 'written', tokens })
const worked = (...events: ChatViewEvent[]) => after(...events).worked
const hadTurn = (...events: ChatViewEvent[]) => after(...events).hadTurn

describe('withChatViewEvent', () => {
  it('has the modes offered to go by a plan in, until others are', () => {
    expect(after(offers('auto', 'default')).offered).toEqual(['auto', 'default'])
    expect(after(offers('auto', 'default'), offers()).offered).toEqual([])
  })

  it('adds the rows that follow, and takes all anew in place of those before', () => {
    const first: ChatViewEvent = { type: 'rows', rows: [row('1')], reset: true, earlier: true }
    const next: ChatViewEvent = { type: 'rows', rows: [row('2')], reset: false, earlier: false }
    expect(after(first, next)).toMatchObject({ rows: [row('1'), row('2')], earlier: true })
    const anew: ChatViewEvent = { type: 'rows', rows: [row('3')], reset: true, earlier: false }
    expect(after(first, next, anew)).toMatchObject({ rows: [row('3')], earlier: false })
    // What was being written, and waited, is told again after them.
    const waits: ChatViewEvent = { type: 'queued', texts: ['2'], retractable: 1 }
    const writes: ChatViewEvent = { type: 'calls', uses: [{ id: 'c', name: 'Read', input: {} }] }
    const all = [first, thinks('t', 0, 'Hm'), piece(1, 0, 'The '), writes, waits]
    expect(after(...all)).toMatchObject({ calls: [{ id: 'c' }], queued: ['2'], retractable: 1 })
    expect(after(...all, anew)).toMatchObject({
      thought: null,
      answer: null,
      calls: [],
      queued: [],
      retractable: 0,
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

  it('puts what the agent thinks together likewise, with when that began and was done', () => {
    const told = [thinks('t', 0, 'Let ', { began: 5 }), thinks('t', 4, 'me', { began: 5 })]
    expect(after(...told).thought).toEqual({ id: 't', text: 'Let me', began: 5 })
    const ended = thinks('t', 6, '', { began: 5, ended: 9 })
    expect(after(...told, ended).thought).toEqual({ id: 't', text: 'Let me', began: 5, ended: 9 })
    expect(after(...told, ended, thinks('u', 0, 'So')).thought).toEqual({ id: 'u', text: 'So' })
    expect(after(...told, thinks(null, 0, '')).thought).toBeNull()
  })

  it('knows how much of what the model wrote in the turn came before its last thought', () => {
    const first = [does('busy', 1, 'one'), thinks('t', 0, ''), wrote(650), thinks('t', 0, 'Hm')]
    const begun = { id: 't', written: 0 }
    expect(after(...first)).toMatchObject({ written: 650, beforeThought: begun })
    // It is the same thought where the conversation is told anew.
    const anew: ChatViewEvent = { type: 'rows', rows: [row('1')], reset: true, earlier: false }
    expect(after(...first, anew, thinks('t', 0, 'Hm'))).toMatchObject({ beforeThought: begun })
    const second = [...first, thinks(null, 0, ''), thinks('u', 0, ''), wrote(900)]
    expect(after(...second)).toMatchObject({
      written: 900,
      beforeThought: { id: 'u', written: 650 },
    })
    // Its tool knows that better than what it said by then.
    expect(after(...first, thinks('u', 0, '', { before: 700 }), wrote(900))).toMatchObject({
      written: 900,
      beforeThought: { id: 'u', written: 700 },
    })
    // Each turn counts anew.
    const next = [...second, does('busy', 2, 'two')]
    expect(after(...next)).toMatchObject({ written: 0, beforeThought: null })
    expect(after(...next, thinks('v', 0, ''))).toMatchObject({
      beforeThought: { id: 'v', written: 0 },
    })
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

  it('knows how long the agent worked before what it does, not how long the user took to answer', () => {
    const asked = [does('busy', 1_000), does('waiting', 4_000)]
    const goesOn = [...asked, does('busy', 9_000)]
    expect(worked()).toBe(0)
    expect([1, 2, 3].map((count) => worked(...goesOn.slice(0, count)))).toEqual([0, 3_000, 3_000])
    expect(worked(...goesOn, does('idle', 10_000, null))).toBe(4_000)
    // It goes on with a message that waited, as with one that comes later it begins anew.
    expect(worked(...goesOn, does('busy', 9_000, 'next'), does('idle', 10_000))).toBe(4_000)
    expect(worked(...goesOn, does('idle', 10_000), does('busy', 20_000))).toBe(0)
    expect(worked(...asked, does('idle', 9_000))).toBe(3_000)
    // Where it is not known since when, unless that is told later.
    const unknown = does('busy', null)
    expect(worked(unknown, does('idle', 9_000))).toBeNull()
    expect(worked(unknown, does('waiting', 9_000), does('busy', 10_000))).toBeNull()
    expect(worked(unknown, does('idle', 9_000), does('busy', 10_000))).toBe(0)
    expect(worked(unknown, does('busy', 1_000), does('idle', 9_000))).toBe(8_000)
  })

  it('knows whether a turn ran since the agent was idle last', () => {
    const ran = [does('busy', 1, null), does('busy', 1), does('busy', 1, null)]
    expect([1, 2, 3].map((count) => hadTurn(...ran.slice(0, count)))).toEqual([false, true, true])
    expect(hadTurn(...ran, does('idle', 2, null))).toBe(false)
    expect(hadTurn(...ran, does('idle', 2, null), does('busy', 3, null))).toBe(false)
  })

  it('knows whether the conversation is summed up, as each word of what the agent does has it', () => {
    const sums: ChatViewEvent = {
      type: 'state',
      status: 'busy',
      since: 5,
      waitingFor: null,
      turn: 't',
      compacting: true,
    }
    expect(after(sums).compacting).toBe(true)
    expect(after(sums, wrote(5)).compacting).toBe(true)
    expect(after(sums, does('busy', 5)).compacting).toBe(false)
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
