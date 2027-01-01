import { expect, it } from 'vitest'
import type { ChatViewAsk } from '../../shared/chat-view'
import {
  askedAs,
  askedId,
  CHAT_READERS,
  firstAsk,
  keptQuestions,
  thoughtItems,
  writtenItems,
} from './chat-readers'

const ask = (id: number, tool: string, input: ChatViewAsk['input']) =>
  ({ id, tool, input, agent: null, suggestions: [] }) satisfies ChatViewAsk

it('has what an agent thinks once it tells some of that, and whether it goes on', () => {
  const thought = { id: 't', text: 'Hm.', began: 5 }
  expect(thoughtItems(null)).toEqual([])
  expect(thoughtItems({ ...thought, text: ' ' })).toEqual([])
  expect(thoughtItems(thought)).toEqual([{ kind: 'thought', ...thought, status: 'running' }])
  expect(thoughtItems({ ...thought, ended: 9 })).toEqual([
    { kind: 'thought', ...thought, ended: 9, status: 'done' },
  ])
})

it('has the calls an agent writes as those that run, of which it has yet to write more', () => {
  expect(writtenItems('claude', [])).toEqual([])
  const uses = [
    { id: 'c1', name: 'Read', input: { file_path: '/work/a.ts' }, began: 5 },
    { id: 'c2', name: 'Bash', input: {} },
  ]
  const calls = [
    { id: 'c1', name: 'Read', file: '/work/a.ts', began: 5 },
    { id: 'c2', name: 'Bash', subject: '' },
  ].map((call) => ({ ...call, status: 'running', writing: true }))
  expect(writtenItems('claude', uses)).toMatchObject([{ kind: 'calls', id: 'c1', calls }])
  const plan = { id: 'p', name: 'plan', input: { plan: '# Pl' } }
  expect(writtenItems('codex', [plan])).toEqual([
    { kind: 'plan', id: 'p', text: '# Pl', approved: false, writing: true },
  ])
})

it('has what an agent asks one after the other, the first of it first', () => {
  const plan = ask(1, 'ExitPlanMode', { plan: '# Plan' })
  const command = ask(2, 'Bash', { command: 'ls' })
  expect(firstAsk('claude', [])).toBeNull()
  expect(firstAsk('claude', [command, plan])).toEqual({
    ask: command,
    card: expect.objectContaining({ kind: 'approval' }),
  })
  const asked = firstAsk('claude', [plan, command])
  expect(asked).toEqual({
    ask: plan,
    card: expect.objectContaining({ kind: 'plan', plan: '# Plan' }),
  })
  expect(askedAs(asked, 'plan')).toBe(asked)
  expect(askedAs(asked, 'questions')).toBeNull()
})

/** Questions of a single one. */
const asks = (question: string) => [{ question, header: '', options: [], several: false }]

it('has where an agent keeps the questions it asks itself, which is where it asked them last', () => {
  const items = [
    { id: '1', questions: asks('Which?') },
    { id: '2', questions: asks('Which?') },
    { id: '3', questions: asks('Why?') },
    { id: '4' },
    // Kept in its place.
    { id: askedId(ask(5, 'questions', {})), questions: asks('How?') },
  ]
  expect(keptQuestions(items, asks('Which?'))).toBe('2')
  expect(keptQuestions(items, asks('How?'))).toBeNull()
})

it('reads Grok Build, whose calls and plans it shows in the chat', () => {
  expect(CHAT_READERS.grok).toMatchObject({ takesAllCommands: true, showsFirst: true })
  expect(CHAT_READERS.grok.askCard).not.toBeNull()
  const plan = ask(1, 'exit_plan_mode', { plan: '# Plan' })
  expect(firstAsk('grok', [plan])).toEqual({
    ask: plan,
    card: expect.objectContaining({ kind: 'plan', plan: '# Plan' }),
  })
  expect(
    writtenItems('grok', [{ id: 'c1', name: 'Bash', input: { command: 'ls' } }]),
  ).toMatchObject([{ kind: 'calls', id: 'c1' }])
})
